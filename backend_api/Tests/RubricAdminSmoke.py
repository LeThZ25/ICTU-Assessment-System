"""QA-05/06: disposable Release server, real cookies, local grading double."""
import json, os, socket, sqlite3, subprocess, sys, tempfile, threading, time
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import httpx

root = Path(__file__).resolve().parents[1]
fixture = json.loads((root/'Tests/Fixtures/demo-v2.json').read_text(encoding='utf-8-sig'))
calls = []

class Mock(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def do_POST(self):
        if self.path != '/api/grading/grade':
            calls.append(self.path)
            self.send_error(503)
            return
        raw = b''
        if self.headers.get('Transfer-Encoding') == 'chunked':
            while size := int(self.rfile.readline(), 16):
                raw += self.rfile.read(size)
                self.rfile.readline()
            self.rfile.readline()
        else:
            raw = self.rfile.read(int(self.headers['Content-Length']))
        data = json.loads(raw)
        tag = data['rubric']['criteria'][0]['criterion_id']
        calls.append((data['answer'], tag, data['submission_kind']))
        self.send_response(200)
        self.send_header('Content-Type','application/json')
        self.end_headers()
        self.wfile.write(json.dumps(dict(suggested_total=7 if tag=='A' else 9,max_score=10)).encode())

def ok(r, status=200):
    assert r.status_code == status, (r.request.url.path, r.status_code, status)
    return r.json() if status == 200 else None

def run(db, url):
    def login(role):
        client = httpx.Client(base_url=url, timeout=15, trust_env=False)
        ok(client.post('/api/auth/login',json=dict(email=fixture['accounts'][role])))
        return client

    admin, lecturer, student, other = map(login,['admin','lecturer','student','lecturerOtherOwner'])
    def clone(table, key, **updates):
        row = dict(db.execute(f'SELECT * FROM {table} LIMIT 1').fetchone())
        row.update(Id=key, **updates)
        db.execute(f"INSERT INTO {table} ({','.join(row)}) VALUES ({','.join('?' for _ in row)})",tuple(row.values()))

    def draft(key):
        db.execute("""INSERT INTO RubricDrafts
            (Id,OwnerEmail,SubjectId,CriteriaJson,QuestionsJson,CreatedAtUtc)
            VALUES (?, ?, ?, '[]', '[]', CURRENT_TIMESTAMP)""",(str(key),fixture['accounts']['lecturer'],key))

    path = '/api/admin/subjects/'
    for i in range(910,917):
        clone('Subjects',i,Code=f'QA{i}',Name=f'Test {i}')
    draft(911)
    clone('Questions',912,SubjectId=912)
    clone('Exams',913,SubjectId=913)
    clone('CourseClasses',914,SubjectId=914,ClassCode='QA914')
    cols = db.execute('pragma table_info(Documents)').fetchall()
    doc = {c[1]: 0 if c[2]=='INTEGER' else 'test' for c in cols if c[3] and c[4] is None}
    doc.update(Id=915,SubjectId=915)
    db.execute(f"INSERT INTO Documents ({','.join(doc)}) VALUES ({','.join('?' for _ in doc)})",tuple(doc.values()))
    db.commit()
    for actor in [lecturer,student]:
        ok(actor.delete(path+'910'),403)
    for i,table in enumerate(['RubricDrafts','Questions','Exams','CourseClasses','Documents'],911):
        ok(admin.delete(path+str(i)),409)
        assert db.execute(f'SELECT COUNT(*) FROM {table} WHERE SubjectId=?',(i,)).fetchone()[0]==1
    print('PASS QA06 roles and five dependencies',flush=True)
    with ThreadPoolExecutor(1) as pool:
        db.execute('BEGIN IMMEDIATE')
        draft(916)
        race = pool.submit(admin.delete,path+'916')
        time.sleep(.2)
        db.commit()
        ok(race.result(),409)
    print('PASS QA06 dependency wins write race',flush=True)
    ui = """
const {chromium} = require(process.argv[2]);
(async()=>{
 const browser=await chromium.launch({channel:'chrome'});
 try {
  const page=await browser.newPage();
  page.setDefaultTimeout(5000);
  const base=process.argv[3];
  await page.route('**/*',r=>new URL(r.request().url()).origin===base?r.continue():r.abort());
  await page.request.post(base+'/api/auth/login',{data:{email:require('./Tests/Fixtures/demo-v2.json').accounts.admin}});
  await page.goto(base+'/admin.html');
  await page.click('[data-panel="classesPanel"]');
  await page.click('#subjectsBody button[value="910"]');
  await page.click('#openSubjectDelete');
  await page.click('#cancelSubjectDelete');
  if(!(await page.request.get(base+'/api/admin/subjects')).ok() ||
     !(await (await page.request.get(base+'/api/admin/subjects')).json()).some(s=>s.id===910)) throw Error('cancel');
  await page.click('#openSubjectDelete');
  const response=page.waitForResponse(r=>r.url().endsWith('/subjects/910') && r.request().method()==='DELETE');
  await page.click('#confirmSubjectDelete');
  if(!(await response).ok()) throw Error('delete');
  await page.waitForSelector('#subjectToDelete option[value="910"]',{state:'detached'});
 } finally {await browser.close();}
})()
"""
    subprocess.run(['node','-',sys.argv[1],url],input=ui,text=True,cwd=root,check=True)
    ok(admin.delete(path+'910'),404)
    audits = db.execute("SELECT * FROM AdminAudits WHERE Action='DeleteSubject'").fetchall()
    assert len(audits)==1 and audits[0]['TargetId']==910 and audits[0]['ActorEmail']==fixture['accounts']['admin']
    print('PASS QA06 Chrome cancel/confirm, replay and single audit',flush=True)

    title='Explain the same example'
    eid=ok(lecturer.post('/api/lecturer/create-exam',json=dict(subjectId=1,courseClassId=1,
        title='QA05',durationMinutes=30,examMode='monitoring',
        newQuestions=[dict(type='essay',questionText=title,keyPoints='private-'+t,cloCode='CLO1') for t in 'AB'])))['examId']
    ids=[r[0] for r in db.execute('SELECT QuestionId FROM ExamQuestions WHERE ExamId=? ORDER BY QuestionId',(eid,))]
    assert len(set(ids))==2
    generate='/api/lecturer/ai-rubrics/generate'
    ambiguous=dict(subjectId=1,examId=eid,question=title,expectedAnswer='Model answer')
    bad=lecturer.post(generate,json=ambiguous)
    ok(bad,400)
    assert bad.json()['code']=='EXAM_RUBRIC_QUESTION' and not calls
    ok(other.post(generate,json=ambiguous),403)
    print('PASS ambiguous rubric rejected before AI')
    for q,t in zip(ids,'AB'):
        rubric=json.dumps(dict(criteria=[dict(name='Same',criterion_id=t,max_points=10)],max_score=10))
        db.execute("""INSERT INTO AiRubrics (SubjectId,ExamId,ExamQuestionSourceId,AssessmentContext,
          QuestionText,ExpectedAnswer,RubricJson,Status,Grounded,CreatedByEmail,CreatedAtUtc,ApprovedAtUtc,UpdatedAtUtc)
          VALUES (1,?,?,'in_class',?,?,?,'Approved',0,?,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)""",
          (eid,q,title,'private-'+t,rubric,fixture['accounts']['lecturer']))
    db.commit()
    code=ok(lecturer.post(f'/api/lecturer/exams/{eid}/toggle-status',json={}))['accessCode']
    start=dict(examId=eid,studentCode=fixture['accounts']['studentCode'],accessCode=code)
    def join():
        r=student.post('/api/student/start-exam',json=start)
        assert all(x not in r.text.lower() for x in ['private-','rubricjson','criterion_id','expectedanswer'])
        return ok(r)['sessionId']
    old=code
    url_otp=f'/api/lecturer/exams/{eid}/reissue-otp?otpMinutes=5'
    start['accessCode']=ok(lecturer.post(url_otp))['accessCode']
    assert start['accessCode']!=old
    wrong=student.post('/api/student/start-exam',json=dict(start,accessCode=old))
    ok(wrong,400)
    assert wrong.json()['code']=='INVALID_OTP'
    db.execute("UPDATE Exams SET OtpExpiresAtUtc=datetime('now','-1 minute') WHERE Id=?",(eid,))
    db.commit()
    expired=student.post('/api/student/start-exam',json=start)
    ok(expired,410)
    assert expired.json()['code']=='OTP_EXPIRED'
    start['accessCode']=ok(lecturer.post(url_otp))['accessCode']
    sid=join()
    status=f'/api/student/exam-sessions/{sid}/submission-status'
    with httpx.Client(base_url=url,trust_env=False) as anon:
        ok(anon.get(status),401)
    ok(lecturer.get(status),403)
    ok(student.get('/api/student/exam-sessions/999999/submission-status'),404)
    assert ok(student.get(status))['receiptId'] is None
    print('PASS old and expired OTP, role and receipt boundary')
    def snapshot():
        return db.execute('SELECT AiRubricSnapshotJson FROM ExamSessions WHERE Id=?',(sid,)).fetchone()[0]
    pinned=snapshot()
    assert len(json.loads(pinned))==2
    db.execute("UPDATE AiRubrics SET RubricJson='{}' WHERE ExamId=? AND ExamQuestionSourceId=?",(eid,ids[0]))
    db.execute('DELETE FROM AiRubrics WHERE ExamId=? AND ExamQuestionSourceId=?',(eid,ids[1]))
    db.commit()
    assert join()==sid
    payload=dict(sessionId=sid,answers=[dict(questionId=q,essayAnswer='answer-'+t) for q,t in zip(ids,'AB')])
    for attempt in (1,2):
        route='/api/student/submit-exam'
        ok(student.post(route,json=payload))
        receipt=ok(student.get(status))
        assert receipt['submitted'] and receipt['receiptId'] and receipt['score'] is None
        assert receipt['gradingStatus']=='PendingReview' and receipt['examId']==eid
        ok(student.post(route,json=payload),400)
        assert ok(student.get(status))==receipt
        assert snapshot()==pinned
        assert sorted(calls)==sorted([('answer-'+t,t,'typed') for t in 'AB']*attempt)
        rows=db.execute('SELECT Score,AiSuggestedScore,GradingStatus FROM ExamAnswers WHERE ExamSessionId=? ORDER BY QuestionId',(sid,))
        assert [tuple(r) for r in rows]==[(0,7,'PendingReview'),(0,9,'PendingReview')]
        if attempt==1:
            reopen=f'/api/lecturer/sessions/{sid}/reopen'
            ok(other.post(reopen),403)
            ok(lecturer.post(reopen))
            assert ok(student.get(status))['receiptId'] is None
            assert join()==sid
    audit=db.execute('SELECT * FROM ExamSessionAudits WHERE ExamSessionId=?',(sid,)).fetchall()
    assert len(audit)==1 and audit[0]['ActorEmail'].casefold()==fixture['accounts']['lecturer'].casefold()
    assert audit[0]['Action']=='ReopenSession' and len(json.loads(audit[0]['BeforeJson'])['Answers'])==2
    ok(other.get(f'/api/lecturer/sessions/{sid}/history'),403)
    ok(lecturer.get(f'/api/lecturer/sessions/{sid}/history'))
    assert not db.execute('pragma foreign_key_check').fetchall()
    print('PASS QA05 same text, pinned A/B, resume/reopen/replay, access, audit, suggestions')

    ok(lecturer.post(reopen))
    db.execute('UPDATE ExamSessions SET AiRubricSnapshotJson=NULL WHERE Id=?',(sid,))
    db.execute('UPDATE ExamQuestions SET SnapshotJson=NULL WHERE ExamId=?',(eid,))
    db.commit()
    calls.clear()
    ok(student.post(route,json=payload))
    assert not calls, "Legacy attempt sent unfrozen bank content to grading"
    assert db.execute("SELECT COUNT(*) FROM ExamAnswers WHERE ExamSessionId=? AND AiSuggestedScore IS NULL AND GradingStatus='PendingReview'",(sid,)).fetchone()[0]==2
    print('PASS QA05 legacy manual only')

with tempfile.TemporaryDirectory() as tmp, ThreadingHTTPServer(('127.0.0.1',0),Mock) as mock:
    threading.Thread(target=mock.serve_forever,daemon=True).start()
    with socket.socket() as sock:
        sock.bind(('127.0.0.1',0))
        url=f'http://127.0.0.1:{sock.getsockname()[1]}'
    ai=f'http://127.0.0.1:{mock.server_port}'
    app=Path(tmp)/'app'
    subprocess.run(['dotnet','publish','backend_api.csproj','--no-restore','-c','Release','-o',str(app),'-v:q'],cwd=root,check=True)
    dbfile=Path(tmp)/'test.db'
    server=subprocess.Popen(['dotnet','backend_api.dll'],cwd=app,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,
        env=dict(os.environ,ASPNETCORE_URLS=url,ASPNETCORE_ENVIRONMENT='Development',DOTNET_ENVIRONMENT='Development',
                 Database__Path=str(dbfile),ICTU_HTTP_SMOKE='1',LOCALAPPDATA=tmp,AiService__PrimaryUrl=ai,AiService__LocalFallbackUrl=ai))
    try:
        for _ in range(80):
            try:
                if httpx.get(url,trust_env=False).is_success: break
            except httpx.TransportError: pass
            time.sleep(.2)
        assert dbfile.exists()
        with closing(sqlite3.connect(dbfile)) as db:
            db.row_factory=sqlite3.Row
            run(db,url)
    finally:
        server.terminate()
        server.wait(timeout=10)
        mock.shutdown()
