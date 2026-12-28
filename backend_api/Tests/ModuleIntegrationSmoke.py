import argparse
from contextlib import closing
import json
import os
import shutil
import socket
import sqlite3
import subprocess
import sys
import tempfile
import time
from pathlib import Path

import httpx

root = Path(__file__).resolve().parents[2]
parser = argparse.ArgumentParser(description="Smoke-test LCMS against the repository AI service and Windows desktop.")
parser.add_argument("--ai", action="store_true", help="Start the Python AI service with its configured model.")
parser.add_argument("--desktop-exe", type=Path, help="Exercise an extracted Release instead of building Desktop.")
parser.add_argument("--desktop", action="store_true", help="Build and exercise the Windows WebView2 app.")
parser.add_argument("--code-room", action="store_true", help="Exercise the ExamRoomSession OTP and code-file contract.")
parser.add_argument("--legacy-db", type=Path, help="Upgrade a temporary SQLite backup of an existing database.")
args = parser.parse_args()
if args.desktop_exe:
    args.desktop = True
if not (args.ai or args.desktop or args.code_room or args.legacy_db):
    parser.error("Select at least one integration to verify.")
test_dir = Path(__file__).resolve().parent
runtime = Path(tempfile.mkdtemp(prefix=".module-smoke-", dir=test_dir))
runtime_resolved = runtime.resolve()
fixture = json.loads((test_dir / "Fixtures/demo-v2.json").read_text(encoding="utf-8-sig"))
published = runtime / "publish"
desktop = args.desktop_exe.resolve(strict=True) if args.desktop_exe else runtime / "desktop/student_desktop_app.exe"
children = []
succeeded = False
live_ai_issues = []

def free_port():
    with socket.socket() as listener:
        listener.bind(('127.0.0.1', 0))
        return listener.getsockname()[1]

def launch(name, args, cwd, values):
    logfile = (runtime / (name + '.log')).open('w', encoding='utf-8')
    with logfile:
        child = subprocess.Popen(args, cwd=cwd, env={**os.environ, **values}, stdout=logfile,
                                 stderr=logfile, creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
    children.append(child)
    return child

def wait(url, process):
    for _ in range(300):
        if process.poll() is not None:
            raise RuntimeError('Process stopped: ' + str(process.returncode))
        try:
            if httpx.get(url, timeout=0.5).is_success:
                return
        except httpx.HTTPError:
            time.sleep(0.2)
    raise RuntimeError('Unreachable: ' + url)

def checked(response, status=200):
    assert response.status_code == status, (response.request.url.path, response.status_code, status)
    return response.json()

try:
    subprocess.run(["dotnet", "publish", str(root / "backend_api/backend_api.csproj"), "--no-restore",
                    "-c", "Release", "-o", str(published), "-v:q"], check=True)
    if args.desktop:
        if os.name != "nt":
            raise RuntimeError("Windows with the WebView2 Runtime is required for --desktop.")
        if not args.desktop_exe:
            subprocess.run(["dotnet", "build", "-c", "Release", str(root / "student_desktop_app/student_desktop_app.csproj"), "--no-restore",
                        "-o", str(desktop.parent), "-v:q"], check=True)
    port = free_port()
    url = f'http://127.0.0.1:{port}'
    ai_port = free_port()
    ai_url = f'http://127.0.0.1:{ai_port}'
    ai = None
    if args.ai:
        ai = launch('ai', [sys.executable, '-m', 'uvicorn', 'app.main:app', '--host', '127.0.0.1',
                           '--port', str(ai_port)], root / 'ai_service',
                    {'AI_UPLOAD_DIR': str(runtime / 'uploads')})
        wait(ai_url + '/', ai)
    db_path = runtime / 'active.db'
    backend_args = ['dotnet', str(published / 'backend_api.dll'), '--AiService:PrimaryUrl=http://127.0.0.1:1',
                    '--AiService:LocalFallbackUrl=' + (ai_url if ai else '')]
    if args.legacy_db:
        db_path = runtime / 'legacy.db'
        original = args.legacy_db.resolve(strict=True)
        with closing(sqlite3.connect(original.as_uri() + "?mode=ro", uri=True)) as source:
            with closing(sqlite3.connect(db_path)) as snapshot:
                source.backup(snapshot)
                before = snapshot.execute('SELECT Id, QuestionText FROM Questions ORDER BY Id').fetchall()
                if snapshot.execute("SELECT 1 FROM sqlite_master WHERE name = 'SchemaMigrations'").fetchone():
                    old_versions = snapshot.execute("SELECT Version FROM SchemaMigrations WHERE Version < 2").fetchall()
                else:
                    old_versions = []
        migration_server = launch('legacy', backend_args, published,
                                  {'ASPNETCORE_ENVIRONMENT': 'Production', 'ASPNETCORE_URLS': url,
                                   'Database__Path': str(db_path), 'ICTU_HTTP_SMOKE': '1',
                                   'LOCALAPPDATA': str(runtime)})
        wait(url + '/index.html', migration_server)
        with closing(sqlite3.connect(db_path)) as db:
            assert db.execute('SELECT Version FROM SchemaMigrations ORDER BY Version').fetchall() == sorted(old_versions) + [(2,)]
            assert db.execute('SELECT Id, QuestionText FROM Questions ORDER BY Id').fetchall() == before
            assert not db.execute('PRAGMA foreign_key_check').fetchall()
            assert db.execute('SELECT COUNT(*) FROM ExamQuestions WHERE SnapshotJson IS NULL').fetchone()[0] == 0
        migration_server.terminate()
        migration_server.wait(timeout=8)
        print('PASS legacy copy migration: schema v2, questions retained, snapshots and FK integrity', flush=True)
        db_path = runtime / 'active.db'

    app = launch('backend', backend_args, published,
                 {'ASPNETCORE_ENVIRONMENT': 'Development', 'ASPNETCORE_URLS': url,
                  'Database__Path': str(db_path), 'ICTU_HTTP_SMOKE': '1', 'LOCALAPPDATA': str(runtime),
                  'AiService__TimeoutSeconds': '35'})
    wait(url + '/index.html', app)
    lecturer = httpx.Client(base_url=url, timeout=55)
    student = httpx.Client(base_url=url, timeout=55)
    checked(lecturer.post('/api/Auth/login', json={'email': fixture['accounts']['lecturer']}))
    checked(student.post('/api/Auth/login', json={'email': fixture['accounts']['student']}))

    code_room_assessment_id = None
    if args.code_room:
        from CodeRoomIntegrationSmoke import verify_code_room
        code_room_assessment_id = verify_code_room(url, lecturer, student, fixture, db_path)

    if ai:
        upload = checked(lecturer.post('/api/lecturer/upload-document',
            data={'subjectId': '1'}, files={'file': ('sample.txt', b'In a database, a transaction can either commit or roll back. Atomicity groups operations into an indivisible unit. Isolation controls concurrent transactions.', 'text/plain')}))
        doc_id = upload['document']['aiDocId']
        assert doc_id
        matrix = checked(lecturer.post('/api/lecturer/generate-questions', json={
            'subjectId': 1, 'courseClassId': 1, 'numMcq': 2, 'numEssay': 1, 'numCode': 0,
            'difficulty': 'Medium', 'topicFocus': 'Transaction ACID', 'aiDocId': doc_id}))
        questions = matrix['questions']
        assert {q['type'] for q in questions} == {'mcq', 'essay'}, [(q['type'], q['source']) for q in questions]
        for q in questions:
            if q['type'] == 'mcq':
                assert all(q['option_' + letter] for letter in 'ABCD') and q['correct_Option'] in 'ABCD'
            else:
                assert q['key_Points']
        print('PASS live local service upload and matrix via API, question sources:', [q['source'] for q in questions], flush=True)
        if not any(q['source'] == 'local_ai' for q in questions):
            live_ai_issues.append('No model-generated question was returned.')
        checked(lecturer.post('/api/lecturer/approve-questions', json={
            'subjectId': 1, 'courseClassId': 1, 'questions': questions}))
        essay_content = next(q for q in questions if q['type'] == 'essay')
        exam = checked(lecturer.post('/api/Lecturer/create-exam', json={
            'subjectId': 1, 'courseClassId': 1, 'title': 'Synthetic AI scoring approval',
            'durationMinutes': 12, 'examMode': 'monitoring',
            'newQuestions': [{'type': 'essay', 'questionText': essay_content['question'],
                              'keyPoints': essay_content['key_Points']}]}))['examId']
        opened = checked(lecturer.post(f'/api/Lecturer/exams/{exam}/toggle-status', json={}))
        attempt = checked(student.post('/api/Student/start-exam', json={
            'examId': exam, 'studentCode': fixture['accounts']['studentCode'], 'studentName': 'Synthetic student',
            'accessCode': opened['accessCode']}))
        session_id = attempt['sessionId']
        qid = attempt['questions'][0]['id']
        pending = checked(student.post('/api/Student/submit-exam', json={
            'sessionId': session_id, 'answers': [{'questionId': qid,
                'essayAnswer': 'Tính nguyên tử bảo đảm các thao tác hoặc cùng thành công hoặc cùng bị hoàn tác. Khi lỗi, rollback giữ dữ liệu nhất quán.'}]}))
        assert pending['gradingStatus'] == 'PendingReview' and pending['score'] is None
        details = checked(lecturer.get(f'/api/Lecturer/submissions/{session_id}/detail'))
        assert details['session']['officialScore'] is None
        assert details['answers'][0]['keyPoints'] == essay_content['key_Points']
        suggested = details['answers'][0]['aiSuggestedScore']
        if suggested is None:
            live_ai_issues.append('The model did not return a usable scoring suggestion.')
            print('PASS unavailable AI leaves the essay waiting for manual review', flush=True)
        else:
            assert 0 <= suggested <= 10
            print('PASS AI submission holds provisional score and rubric separately from official grade', flush=True)
        checked(lecturer.post('/api/Lecturer/override-score', json={
            'sessionId': session_id, 'newScore': 8, 'lecturerFeedback': 'Synthetic approval',
            'questionScores': [{'questionId': qid, 'score': 8, 'comment': 'Reviewed'}]}))
        history = checked(student.get('/api/Student/history/' + fixture['accounts']['studentCode']))
        assert any(entry['examTitle'] == 'Synthetic AI scoring approval' and entry['score'] == 8 for entry in history)
        audit = checked(lecturer.get(f'/api/Lecturer/sessions/{session_id}/history'))
        assert audit and audit[0]['action'] == 'OverrideScore'
        print('PASS lecturer finalizes the score; student and audit show official result', flush=True)

    if args.desktop and args.code_room:
        room = checked(lecturer.post(
            f'/api/Lecturer/in-class-assessments/{code_room_assessment_id}/sessions',
            json={'courseClassId': fixture['courseClassId'], 'ipPolicy': 'any'}))['session']
        room_id = room['id']
        rotated = checked(lecturer.post(f'/api/Lecturer/exam-room-sessions/{room_id}/reissue-otp'))
        debug_port = free_port()
        native = launch('desktop', [str(desktop), '--local-qa', url], desktop.parent,
                        {'WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS': f'--remote-debugging-port={debug_port} --remote-debugging-address=127.0.0.1',
                         'WEBVIEW2_USER_DATA_FOLDER': str(runtime / 'webview-profile'),
                         'TMP': str(runtime), 'TEMP': str(runtime)})
        wait(f'http://127.0.0.1:{debug_port}/json/list', native)
        contents = 'def answer():\n    return 42\n'
        desktop_test = {'debugPort': debug_port, 'roomId': room_id, 'oldOtp': room['sessionOtp'],
                        'otp': rotated['sessionOtp'], 'deadline': room['submissionDeadlineUtc'],
                        'email': fixture['accounts']['student'],
                        'code': fixture['accounts']['studentCode'], 'contents': contents}
        handles = set()

        def room_phase(phase, monitoring):
            subprocess.run(['node', str(test_dir / 'DesktopCodeRoomSmoke.mjs')],
                           env={**os.environ, 'ICTU_TEST_DESKTOP': json.dumps({**desktop_test, 'phase': phase})},
                           check=True, timeout=75)
            title = 'IAS - ICTU Assessment System' + (' [Monitoring]' if monitoring else '')
            handle = subprocess.check_output(['powershell', '-NoProfile', '-Command',
                f"$p=Get-Process -Id {native.pid}; for($i=0;$i -lt 50;$i++){{"
                f"$p.Refresh(); if($p.MainWindowTitle -ceq '{title}'){{$p.MainWindowHandle.ToInt64(); exit 0}}; Start-Sleep -Milliseconds 100}}; exit 1"],
                text=True, timeout=15)
            handles.add(int(handle.strip()))
            assert len(handles) == 1 and 0 not in handles
            print(f'PASS WinForms PID={native.pid} HWND={handle.strip()} room={room_id} {phase}: {title}', flush=True)

        status_url = f'/api/Student/exam-room-sessions/{room_id}/status'
        history_url = f'/api/Lecturer/exam-room-sessions/{room_id}/code-submissions'
        for attempt, score in enumerate((8.5, 9.5), start=1):
            feedback = f'Reviewed on desktop attempt {attempt}'
            contents = f'def answer():\n    return {41 + attempt}\n'
            desktop_test.update(attempt=attempt, contents=contents, score=score, feedback=feedback)
            if attempt == 2:
                room_phase('still-closed', False)
                previous = submission_id
                checked(lecturer.post(f'/api/Lecturer/code-submissions/{previous}/reopen'))
            for phase in ('join' if attempt == 1 else 'reopened', 'refresh'):
                status = checked(student.get(status_url))
                assert status['roomAttempt'] == attempt and status['joined'] == (phase != 'join')
                assert status['canSubmit'] == (phase != 'join') and status['submission'] is None
                room_phase(phase, True)
                status = checked(student.get(status_url))
                assert status['roomAttempt'] == attempt and status['joined'] and status['canSubmit']
                assert status['submission'] is None
                assert len(checked(lecturer.get(history_url))['submissions']) == attempt - 1
            room_phase('submit', False)
            status = checked(student.get(status_url))
            assert status['roomAttempt'] == attempt and not status['canSubmit']
            assert status['submission']['status'] == 'PendingGrading'
            submission_id = status['submission']['id']
            assert status['submission']['originalFileName'] == 'desktop_main.py'
            received = lecturer.get(f'/api/Lecturer/code-submissions/{submission_id}/file')
            assert received.status_code == 200 and received.content == contents.encode('utf-8')
            duplicate = student.post('/api/Student/submit-code-file', data={'sessionId': str(room_id)},
                                     files={'file': ('again.py', b'print(1)', 'text/plain')})
            assert duplicate.status_code == 409 and duplicate.json()['code'] == 'ALREADY_SUBMITTED'
            checked(lecturer.post(f'/api/Lecturer/code-submissions/{submission_id}/confirm',
                                  json={'score': score, 'feedback': feedback}))
            room_phase('grade', False)
            status = checked(student.get(status_url))
            assert not status['canSubmit'] and status['roomAttempt'] == attempt
            history = {s['id']: s for s in checked(lecturer.get(history_url))['submissions']}
            assert len(history) == attempt
            for result in (status['submission'], history[submission_id]):
                assert result['status'] == 'LecturerConfirmed' and result['score'] == score
                assert result['feedbackReport'] == feedback
            if attempt == 2:
                assert submission_id != previous and history[previous]['status'] == 'Reopened'
                assert history[previous]['score'] == 8.5
            print(f'PASS attempt={attempt} submission={submission_id} duplicate=409 score={score} feedback matches', flush=True)
        checked(lecturer.post(f'/api/Lecturer/exam-room-sessions/{room_id}/close'))
        room = checked(lecturer.post(
            f'/api/Lecturer/in-class-assessments/{code_room_assessment_id}/sessions',
            json={'courseClassId': fixture['courseClassId'], 'ipPolicy': 'any'}))['session']
        room_id = room['id']
        rotated = checked(lecturer.post(f'/api/Lecturer/exam-room-sessions/{room_id}/reissue-otp'))
        desktop_test.update(roomId=room_id, oldOtp=room['sessionOtp'], otp=rotated['sessionOtp'],
                            deadline=room['submissionDeadlineUtc'])
        room_phase('rejoin', True)
        checked(lecturer.post(f'/api/Lecturer/exam-room-sessions/{room_id}/close'))
        room_phase('closed', False)
        subprocess.run(['node', str(test_dir / 'DesktopCodeRoomSmoke.mjs')],
                       env={**os.environ, 'ICTU_TEST_DESKTOP': json.dumps({**desktop_test, 'phase': 'exit'})},
                       check=True, timeout=15)
        assert native.wait(timeout=10) == 0, 'Windows client did not close normally'
        print('PASS T07–T09 native desktop ExamRoomSession contract persisted in isolated SQLite', flush=True)
    elif args.desktop:
        exam = checked(lecturer.post('/api/Lecturer/create-exam', json={
            'subjectId': 1, 'courseClassId': 1, 'title': 'Desktop smoke isolated exam',
            'durationMinutes': 12, 'examMode': 'monitoring', 'questionIds': [1]}))['examId']
        opened = checked(lecturer.post(f'/api/Lecturer/exams/{exam}/toggle-status', json={}))
        fresh = checked(lecturer.post(f'/api/Lecturer/exams/{exam}/reissue-otp', json={}))
        debug_port = free_port()
        native = launch('desktop', [str(desktop), '--local-qa', url], desktop.parent,
                        {'WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS': f'--remote-debugging-port={debug_port} --remote-debugging-address=127.0.0.1',
                         'WEBVIEW2_USER_DATA_FOLDER': str(runtime / 'webview-profile'),
                         'TMP': str(runtime), 'TEMP': str(runtime)})
        wait(f'http://127.0.0.1:{debug_port}/json/list', native)
        desktop_test = {'debugPort': debug_port, 'exam': exam, 'oldOtp': opened['accessCode'],
                        'otp': fresh['accessCode'], 'email': fixture['accounts']['student'],
                        'code': fixture['accounts']['studentCode']}
        for phase in ('join', 'resume'):
            subprocess.run(['node', str(test_dir / 'DesktopDemoSmoke.mjs')],
                           env={**os.environ, 'ICTU_TEST_DESKTOP': json.dumps({**desktop_test, 'phase': phase})},
                           check=True, timeout=60)
            if phase == 'join':
                checked(lecturer.post(f'/api/Lecturer/exams/{exam}/toggle-status', json={}))
                matching = [row for row in checked(student.get('/api/Student/active-exams')) if row['id'] == exam]
                assert len(matching) == 1 and matching[0]['canResume'], 'Closed exam should remain visible to the student'

        assert native.wait(timeout=10) == 0, 'Windows client did not close normally'
        history = checked(student.get('/api/Student/history/' + fixture['accounts']['studentCode']))
        assert any(entry['examTitle'] == 'Desktop smoke isolated exam' and entry['score'] == 10 for entry in history)
        print('PASS native desktop attempt and score persisted in SQLite', flush=True)
    if live_ai_issues:
        raise RuntimeError(' '.join(live_ai_issues))
    succeeded = True
finally:
    for child in reversed(children):
        if child.poll() is None:
            child.terminate()
            child.wait(timeout=10)
    if succeeded:
        if runtime.resolve() != runtime_resolved or runtime_resolved.parent != test_dir:
            raise RuntimeError("Unexpected isolated work directory location")
        for attempt in range(5):
            try:
                shutil.rmtree(runtime_resolved)
                break
            except OSError:
                if attempt == 4:
                    print('Some test artifacts remain at', runtime_resolved, flush=True)
                time.sleep(0.3)
    else:
        print('Test logs:', runtime_resolved, flush=True)
