"""Exercise password sign-in, reset, lockout and migration against isolated HTTP servers."""
from contextlib import closing
from pathlib import Path
import os
import secrets
import shutil
import socket
import sqlite3
import subprocess
import tempfile
import time

import httpx


root = Path(__file__).resolve().parents[2]
runtime = Path(tempfile.mkdtemp(prefix='.password-smoke-', dir=Path(__file__).resolve().parent))
published = runtime / 'publish'
database = runtime / 'test.db'
password = secrets.token_urlsafe(24)
replacement = secrets.token_urlsafe(24)
email = 'password_admin@ictu.edu.vn'
subprocess.run(['dotnet', 'publish', str(root / 'backend_api/backend_api.csproj'), '--no-restore',
                '-c', 'Release', '-o', str(published), '-v:q'], check=True)
process = None
clients = []
succeeded = False


def start(environment):
    global process
    with socket.socket() as listener:
        listener.bind(('127.0.0.1', 0))
        port = listener.getsockname()[1]
    base = f'http://127.0.0.1:{port}'
    with (runtime / (environment + '.log')).open('w', encoding='utf-8') as log:
        process = subprocess.Popen(['dotnet', str(published / 'backend_api.dll')], cwd=published,
            env={**os.environ, 'ASPNETCORE_ENVIRONMENT': environment, 'DOTNET_ENVIRONMENT': environment,
                 'ASPNETCORE_URLS': base, 'Database__Path': str(database), 'ICTU_HTTP_SMOKE': '1',
                 'Admin__BootstrapEmail': email, 'Admin__BootstrapPassword': password},
            stdout=log, stderr=log, creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0))
    client = httpx.Client(base_url=base, timeout=15)
    clients.append(client)
    for _ in range(100):
        if process.poll() is not None:
            raise RuntimeError('Server startup failed, see ' + str(runtime))
        try:
            if client.get('/admin.html').is_success:
                return client
        except httpx.HTTPError:
            pass
        time.sleep(0.2)
    raise RuntimeError('Server startup timeout')


def stop():
    global process
    if process and process.poll() is None:
        process.terminate()
        process.wait(timeout=10)
    process = None


def expect(response, status):
    assert response.status_code == status, (response.request.url.path, response.status_code, status)
    return response.json() if response.content else None


def login(client, user, secret, portal='Admin'):
    return client.post('/api/auth/password-login', json={'email': user, 'password': secret, 'portal': portal})


try:
    admin = start('Production')
    response = login(admin, email, password)
    expect(response, 200)
    assert 'secure' in response.headers.get('set-cookie', '').lower()
    expect(admin.post('/api/auth/login', json={'email': email}), 403)
    stop()
    with closing(sqlite3.connect(database)) as db:
        row = db.execute('SELECT PasswordHash, PasswordVersion FROM Users WHERE Email=?', (email,)).fetchone()
        assert row[0] and password not in row[0] and row[1]
        db.execute('ALTER TABLE Users DROP COLUMN PasswordHash')
        db.execute('ALTER TABLE Users DROP COLUMN PasswordVersion')
        db.execute('ALTER TABLE Users DROP COLUMN PasswordFailedAttempts')
        db.execute('ALTER TABLE Users DROP COLUMN PasswordLockedUntilUtc')
        # The migrator reads MAX(Version); rewind the temporary fixture to v3.
        db.execute('DELETE FROM SchemaMigrations WHERE Version >= 4')
        db.commit()
    admin = start('Development')
    expect(login(admin, email, password), 200)
    assert expect(admin.get('/api/auth/session'), 200)['user']['signInMethod'] == 'password'
    print('PASS password works in Production, secure cookie issued, v3 migration preserves accounts', flush=True)

    lecturer_email = 'gv_password_test@ictu.edu.vn'
    dto = {'email': lecturer_email, 'fullName': 'Password fixture lecturer', 'role': 'Lecturer',
           'password': password, 'isActive': True}
    expect(admin.post('/api/admin/users', json={**dto, 'password': 'short'}), 400)
    user_id = expect(admin.post('/api/admin/users', json=dto), 200)['id']
    entries = expect(admin.get('/api/admin/users'), 200)
    assert all('passwordHash' not in row and 'passwordVersion' not in row for row in entries)
    assert next(row for row in entries if row['id'] == user_id)['hasPassword']
    lecturer = httpx.Client(base_url=str(admin.base_url), timeout=15)
    clients.append(lecturer)
    expect(lecturer.post('/api/auth/password-login', headers={'Origin': 'https://untrusted.example'},
        json={'email': lecturer_email, 'password': password, 'portal': 'Lecturer'}), 403)
    expect(login(lecturer, lecturer_email.upper(), password, 'Lecturer'), 200)
    expect(lecturer.get('/api/Lecturer/subjects'), 200)
    expect(lecturer.get('/api/admin/users'), 403)
    expect(lecturer.put(f'/api/admin/users/{user_id}', json={**dto, 'password': replacement}), 403)
    expect(login(lecturer, lecturer_email, password, 'Admin'), 403)
    expect(login(lecturer, lecturer_email, 'wrong', 'Lecturer'), 401)
    expect(login(lecturer, lecturer_email, password, 'Lecturer'), 200)
    print('PASS Admin creates a password lecturer; sign-in and API role boundaries are enforced', flush=True)

    expect(admin.put(f'/api/admin/users/{user_id}', json={**dto, 'password': replacement}), 200)
    expect(lecturer.get('/api/auth/session'), 401)
    expect(login(lecturer, lecturer_email, password, 'Lecturer'), 401)
    expect(login(lecturer, lecturer_email, replacement, 'Lecturer'), 200)
    expect(admin.put(f'/api/admin/users/{user_id}', json={**dto, 'password': None, 'isActive': False}), 200)
    expect(lecturer.get('/api/auth/session'), 401)
    audits = expect(admin.get('/api/admin/audit'), 200)
    assert password not in str(audits) and replacement not in str(audits)
    print('PASS password reset revokes old sessions, disabled account is rejected, audit contains no credentials', flush=True)

    stop()
    admin = start('Development')
    expect(login(admin, email, password), 200)
    student_code = 'DTC909090901'
    student_email = student_code.lower() + '@ictu.edu.vn'
    fixture_password = secrets.token_urlsafe(24)
    student_dto = {
        'email': student_email, 'fullName': 'Password fixture student', 'role': 'Student',
        'studentCode': student_code, 'password': fixture_password, 'isActive': True,
    }
    student_id = expect(admin.post('/api/admin/users', json=student_dto), 200)['id']
    student = httpx.Client(base_url=str(admin.base_url), timeout=15)
    clients.append(student)
    expect(login(student, student_email, fixture_password, 'Student'), 200)
    identity = expect(student.get('/api/auth/session'), 200)['user']
    assert (identity['role'], identity['studentCode'], identity['signInMethod']) == (
        'Student', student_code, 'password')
    assert isinstance(expect(student.get(f'/api/Student/my-classes/{student_code}'), 200), list)
    student_reset = secrets.token_urlsafe(24)
    expect(admin.put(f'/api/admin/users/{student_id}', json={**student_dto, 'password': student_reset}), 200)
    expect(student.get('/api/auth/session'), 401)
    expect(login(student, student_email, student_reset, 'Student'), 200)
    assert expect(student.get('/api/auth/session'), 200)['user']['studentCode'] == student_code
    print('PASS Student password sign-in, class list and Admin password reset', flush=True)

    stop()
    admin = start('Development')
    expect(login(admin, email, password), 200)
    expect(admin.put(f'/api/admin/users/{user_id}', json={**dto, 'password': replacement}), 200)
    for _ in range(5):
        expect(login(admin, lecturer_email, 'wrong', 'Lecturer'), 401)
    expect(login(admin, lecturer_email, replacement, 'Lecturer'), 401)
    stop()
    admin = start('Development')
    expect(login(admin, lecturer_email, replacement, 'Lecturer'), 401)
    expect(login(admin, email, password), 200)
    expect(admin.put(f'/api/admin/users/{user_id}', json={**dto, 'password': replacement}), 200)
    expect(login(admin, lecturer_email, replacement, 'Lecturer'), 200)
    for _ in range(7):
        login(admin, 'unknown@ictu.edu.vn', 'wrong', 'Lecturer')
    expect(login(admin, email, password), 429)
    print('PASS lockout survives restart, Admin reset unlocks account, per-IP rate limit applies', flush=True)
    print('PASSWORD_LOGIN_SMOKE=PASS', flush=True)
    succeeded = True
finally:
    stop()
    for client in clients:
        client.close()
    if succeeded:
        if runtime.resolve().parent != Path(__file__).resolve().parent:
            raise RuntimeError('Unexpected password test directory')
        shutil.rmtree(runtime)
    else:
        print('Evidence:', runtime, flush=True)
