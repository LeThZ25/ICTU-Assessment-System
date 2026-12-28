"""Local synthetic HTTP workload. No external target parameter."""
import argparse, asyncio, json, math, os, socket, sqlite3, subprocess, tempfile, time
from collections import Counter, defaultdict
from contextlib import closing
from pathlib import Path
import httpx
from SignalRConcurrencySmoke import ROOT, FIXTURE, login, checked

parser=argparse.ArgumentParser()
parser.add_argument('--users',type=int,choices=[100,150,200],default=100)
parser.add_argument('--duration',type=int,default=5)
args=parser.parse_args()
if not 5 <= args.duration <= 9000:
    parser.error('duration 5..9000 seconds')
n=args.users
metrics=defaultdict(list)
errors=Counter()
clock=time.perf_counter

async def request(client,label,path,body=None,expected=(200,)):
    start=clock()
    try:
        r=await (client.get(path) if body is None else client.post(path,json=body))
        status=r.status_code
    except httpx.HTTPError:
        status=0
    metrics[label].append((clock()-start,status))
    if status not in expected:
        errors[label]+=1
    if status==200:
        return r.json()
    return {}

async def workload(url,db_path):
    with closing(login(url,FIXTURE['accounts']['lecturer'])) as lecturer:
        c1=FIXTURE['courseClassId']
        with closing(sqlite3.connect(db_path)) as db:
            q=db.execute("SELECT Id FROM Questions WHERE SubjectId=1 AND IsApproved=1 AND Type='mcq' LIMIT 1").fetchone()[0]
            synthetic=[(f'DTC20519{i:04d}',f'dtc20519{i:04d}@ictu.edu.vn') for i in range(1,n+1)]
            for code,email in synthetic:
                db.execute("INSERT INTO Students(StudentCode,FullName,ClassCode) VALUES (?,?,'TEST')",(code,code))
                db.execute("INSERT INTO Users(Email,FullName,Role,StudentCode,AuthProvider,Department,Title,IsActive,CreatedAt) VALUES (?,?,'Student',?,'Google','QA','Test',1,CURRENT_TIMESTAMP)",(email,code,code))
                db.execute("INSERT INTO ClassEnrollments(CourseClassId,StudentCode,StudentName,AdministrativeClass,StudentEmail,EnrolledAt) VALUES (?,?,?,'TEST',?,CURRENT_TIMESTAMP)",(c1,code,code,email))
            db.commit()
        eid=checked(lecturer.post('/api/Lecturer/create-exam',json=dict(subjectId=1,courseClassId=c1,title='QA Load',examMode='monitoring',durationMinutes=180,questionIds=[q])))['examId']
        otp=checked(lecturer.post(f'/api/Lecturer/exams/{eid}/toggle-status',json={}))['accessCode']
    import ssl
    context=ssl.create_default_context()
    clients=[httpx.AsyncClient(base_url=url,timeout=45,trust_env=False,verify=context) for _ in synthetic]
    async def wave(label,indices,path,body=None):
        start=clock()
        values=await asyncio.gather(*(request(clients[i],label,path(i),body(i) if body else None) for i in indices))
        if label!='read':
            print(label,'wave seconds',round(clock()-start,3),flush=True)
        return dict(zip(indices,values))
    try:
        await request(clients[0],'anonymous','/api/Student/exam-sessions/1/submission-status',expected=(401,))
        users=range(n)
        await wave('login',users,lambda i:'/api/Auth/login',lambda i:dict(email=synthetic[i][1]))
        start=lambda i:dict(examId=eid,studentCode=synthetic[i][0],accessCode=otp)
        join='/api/Student/start-exam'
        await request(clients[0],'forbidden',join,start(1),(403,))
        sessions=await wave('join',users,lambda i:join,start)
        ids={i:v['sessionId'] for i,v in sessions.items() if 'sessionId' in v}
        assert len(ids)==n==len(set(ids.values()))
        assert all(not any(k.lower() in ('correctoption','keypoints','rubric','accesscode','otp') and val for k,val in v['questions'][0].items()) for v in sessions.values())
        status=lambda i:f'/api/Student/exam-sessions/{ids[i]}/submission-status'
        await request(clients[1],'other',status(0),expected=(404,))
        assert (await request(clients[0],'resume',join,start(0))).get('sessionId')==ids[0]
        finish=clock()+args.duration
        while clock()<finish:
            tick=clock()
            views=await wave('read',users,status)
            assert all(not v.get('submitted') and v.get('score') is None and not v.get('receiptId') for v in views.values())
            await asyncio.sleep(max(0,min(finish,tick+3)-clock()))
        submit='/api/Student/submit-exam'
        answer=lambda i:dict(sessionId=ids[i],answers=[dict(questionId=q,selectedOption='A')])
        await wave('submit',users,lambda i:submit,answer)
        await asyncio.gather(*(request(clients[i],'duplicate',submit,answer(i),(400,409)) for i in range(2)))
        receipts=await wave('receipt',users,status)
        assert all(v.get('submitted') and v.get('sessionId')==ids[i] and v.get('receiptId') for i,v in receipts.items())
        assert len({v['receiptId'] for v in receipts.values()})==n
        with closing(sqlite3.connect(db_path)) as db:
            counts=db.execute("""SELECT s.StudentCode,count(distinct s.Id),count(a.Id)
              FROM ExamSessions s LEFT JOIN ExamAnswers a ON s.Id=a.ExamSessionId
              WHERE s.ExamId=? GROUP BY s.StudentCode""",(eid,)).fetchall()
            assert len(counts)==n and all(r[1:]==(1,1) for r in counts)
            assert db.execute('PRAGMA integrity_check').fetchone()[0]=='ok'
            assert not db.execute('PRAGMA foreign_key_check').fetchall()
        print('PASS sessions answers receipts integrity FK',n)
    finally:
        await asyncio.gather(*(c.aclose() for c in clients))

def main():
    with tempfile.TemporaryDirectory() as tmp:
        db=Path(tmp)/'load.db'
        app=Path(tmp)/'app'
        subprocess.run(['dotnet','publish',str(ROOT/'backend_api/backend_api.csproj'),'-c','Release','--no-restore','-o',str(app),'-v:q'],check=True)
        with socket.socket() as sock:
            sock.bind(('127.0.0.1',0))
            url='http://127.0.0.1:'+str(sock.getsockname()[1])
        env=dict(os.environ,ASPNETCORE_ENVIRONMENT='Development',DOTNET_ENVIRONMENT='Development',ASPNETCORE_URLS=url,
                 Database__Path=str(db),ICTU_HTTP_SMOKE='1',LOCALAPPDATA=tmp,AiService__PrimaryUrl='http://127.0.0.1:1',
                 AiService__LocalFallbackUrl='http://127.0.0.1:1',Logging__LogLevel__Default='Warning')
        server=subprocess.Popen(['dotnet','backend_api.dll'],cwd=app,env=env,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
        try:
            for _ in range(80):
                try:
                    if httpx.get(url,trust_env=False).is_success: break
                except httpx.HTTPError: pass
                time.sleep(.2)
            assert db.exists()
            started=clock()
            asyncio.run(workload(url,db))
            print("elapsed seconds",round(clock()-started,2))
        finally:
            if server.poll() is None:
                try:
                    print('resources',subprocess.check_output(['powershell','-NoProfile','-Command',
                        f'Get-Process -Id {server.pid} | Select-Object CPU,PeakWorkingSet64 | ConvertTo-Json -Compress'],text=True).strip(), 'logical CPUs',os.cpu_count())
                finally:
                    server.terminate()
                    server.wait(timeout=10)
            for label,items in metrics.items():
                times=sorted(x[0]*1000 for x in items)
                print(label,dict(Counter(x[1] for x in items)),*[round(times[math.ceil(len(times)*p)-1],1) for p in (.5,.95,.99)])
            print('unexpected',dict(errors),'total',sum(map(len,metrics.values())))
        assert not errors
        assert sorted(x[0] for x in metrics['read'])[math.ceil(.95*len(metrics['read']))-1]<1

if __name__=='__main__':
    main()
