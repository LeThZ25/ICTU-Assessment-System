"""T10/T11: real SignalR connections and concurrent SQLite HTTP flows on a disposable database."""

from concurrent.futures import ThreadPoolExecutor, as_completed
from contextlib import closing
import json
import math
import os
from pathlib import Path
import socket
import sqlite3
import statistics
import subprocess
import sys
import tempfile
import time

import httpx
from websockets.sync.client import connect


ROOT = Path(__file__).resolve().parents[2]
TESTS = Path(__file__).resolve().parent
FIXTURE = json.loads((TESTS / "Fixtures/demo-v2.json").read_text(encoding="utf-8-sig"))
RS = "\x1e"


def verify(condition, explanation):
    if not condition:
        raise AssertionError(explanation)


def checked(response, expected=200):
    verify(response.status_code == expected,
           f"{response.request.method} {response.request.url.path}: {response.status_code}, "
           f"expected {expected}, body={response.text[:250]}")
    return response.json()


def connect_as(url, client):
    cookie = client.cookies.get("ICTU.Auth.Session")
    verify(bool(cookie), "Missing authenticated session cookie")
    return SignalRPeer(url, f"ICTU.Auth.Session={cookie}")


class SignalRPeer:
    def __init__(self, url, cookie):
        self.connection = connect(url.replace("http://", "ws://") + "/examHub",
                                  additional_headers={"Cookie": cookie}, open_timeout=5,
                                  legacy=True)
        self.pending = []
        self.events = []
        self.serial = 0
        self.connection.send('{"protocol":"json","version":1}' + RS)
        handshake = self.connection.recv(timeout=5)
        verify(handshake.startswith("{}" + RS), f"Invalid SignalR handshake: {handshake!r}")

    def read(self, timeout=2):
        if not self.pending:
            raw = self.connection.recv(timeout=timeout)
            self.pending.extend(json.loads(frame) for frame in raw.split(RS) if frame)
        return self.pending.pop(0)

    def invoke(self, method, *args, allowed=True):
        self.serial += 1
        call_id = str(self.serial)
        self.connection.send(json.dumps({"type": 1, "invocationId": call_id,
                                         "target": method, "arguments": list(args)}) + RS)
        limit = time.monotonic() + 6
        while time.monotonic() < limit:
            message = self.read(max(0.1, limit - time.monotonic()))
            if message.get("type") == 3 and message.get("invocationId") == call_id:
                error = message.get("error")
                verify((error is None) == allowed, f"{method}: unexpected completion {message}")
                return
            if message.get("type") == 1:
                self.events.append(message)
        raise AssertionError(f"No SignalR completion for {method}")

    def expect_event(self, name, session_id):
        limit = time.monotonic() + 5
        while time.monotonic() < limit:
            for index, event in enumerate(self.events):
                if event.get("target") == name:
                    found = self.events.pop(index)
                    verify(found["arguments"][0]["sessionId"] == session_id,
                           f"Incorrect {name} session: {found}")
                    return
            message = self.read(max(0.1, limit - time.monotonic()))
            if message.get("type") == 1:
                self.events.append(message)
        raise AssertionError(f"Missing SignalR event {name} for session {session_id}")

    def expect_quiet(self, names, timeout=0.65):
        limit = time.monotonic() + timeout
        while time.monotonic() < limit:
            try:
                message = self.read(max(0.05, limit - time.monotonic()))
            except TimeoutError:
                break
            if message.get("type") == 1:
                self.events.append(message)
        unexpected = [e for e in self.events if e.get("target") in names]
        verify(not unexpected, f"Unauthorized SignalR listener received {unexpected}")

    def close(self):
        self.connection.close()


def login(url, email):
    client = httpx.Client(base_url=url, timeout=45)
    checked(client.post("/api/Auth/login", json={"email": email}))
    return client


def create_exam(lecturer, course_class_id, question_id, title):
    exam = checked(lecturer.post("/api/Lecturer/create-exam", json={
        "subjectId": 0, "courseClassId": course_class_id, "title": title,
        "durationMinutes": 15, "examMode": "monitoring", "monitoringAllowedApps": ["code"], "monitoringBlockedApps": ["calculator"], "questionIds": [question_id]}))
    opened = checked(lecturer.post(f"/api/Lecturer/exams/{exam['examId']}/toggle-status", json={}))
    return exam["examId"], opened["accessCode"]


def start_exam(client, exam_id, code, otp):
    return checked(client.post("/api/Student/start-exam", json={
        "examId": exam_id, "studentCode": code,
        "studentName": f"Synthetic {code}", "accessCode": otp}))


def submit_exam(client, session_id, question_id):
    started = time.perf_counter()
    try:
        response = client.post("/api/Student/submit-exam", json={
            "sessionId": session_id,
            "answers": [{"questionId": question_id, "selectedOption": "A"}]})
        return response.status_code, (time.perf_counter() - started) * 1000, response.text[:160]
    except httpx.HTTPError as exc:
        return "network", (time.perf_counter() - started) * 1000, str(exc)[:160]


def db_counts(path):
    with closing(sqlite3.connect(path, timeout=30)) as db:
        db.execute("PRAGMA busy_timeout=30000")
        counts = {name: db.execute(f'SELECT COUNT(*) FROM "{name}"').fetchone()[0]
                  for name in ("ExamSessions", "ExamAnswers", "ExamSessionAudits", "CheatingLogs")}
        verify(db.execute("PRAGMA integrity_check").fetchone()[0] == "ok", "SQLite integrity check failed")
        verify(not db.execute("PRAGMA foreign_key_check").fetchall(), "SQLite foreign key check failed")
        return counts


def measure(label, samples):
    values = sorted(samples)
    result = {"count": len(values), "meanMs": round(statistics.mean(values), 1),
              "p95Ms": round(values[math.ceil(len(values) * 0.95) - 1], 1),
              "maxMs": round(values[-1], 1)}
    print(f"{label}: {json.dumps(result)}", flush=True)
    return result


def main():
    with tempfile.TemporaryDirectory(prefix="t10-t11-", dir=TESTS) as directory:
        runtime = Path(directory)
        published = runtime / "publish"
        db_path = runtime / "active.db"
        subprocess.run(["dotnet", "publish", str(ROOT / "backend_api/backend_api.csproj"),
                        "--no-restore", "-c", "Release", "-o", str(published), "-v:q"], check=True)
        with socket.socket() as listener:
            listener.bind(("127.0.0.1", 0))
            port = listener.getsockname()[1]
        url = f"http://127.0.0.1:{port}"
        env = {**os.environ, "ASPNETCORE_ENVIRONMENT": "Development", "ASPNETCORE_URLS": url,
               "Database__Path": str(db_path), "ICTU_HTTP_SMOKE": "1",
               "LOCALAPPDATA": str(runtime), "AiService__TimeoutSeconds": "4"}
        log_file = runtime / "server.log"
        with log_file.open("w", encoding="utf-8") as log:
            server = subprocess.Popen(["dotnet", str(published / "backend_api.dll"),
                                       "--AiService:PrimaryUrl=http://127.0.0.1:1", "--AiService:LocalFallbackUrl=http://127.0.0.1:1"],
                                      cwd=published, env=env, stdout=log, stderr=log)
        peers = []
        clients = []
        try:
            last_connection_issue = None
            for attempt in range(80):
                verify(server.poll() is None, f"Server exited {server.returncode}")
                try:
                    response = httpx.get(url + "/index.html", timeout=0.5)
                    last_connection_issue = f"GET /index.html: HTTP {response.status_code}"
                    if response.status_code == 200:
                        break
                except httpx.HTTPError as exc:
                    last_connection_issue = repr(exc)
                time.sleep(0.2)
            else:
                raise AssertionError(f"Test server unreachable: {last_connection_issue}")

            lecturer1 = login(url, FIXTURE["accounts"]["lecturer"])
            lecturer2 = login(url, "gv_lethib@ictu.edu.vn")
            lecturer3 = login(url, "gv_tranvanc@ictu.edu.vn")
            student1 = login(url, FIXTURE["accounts"]["student"])
            student2 = login(url, "dtc205122002@ms.ictu.edu.vn")
            clients.extend([lecturer1, lecturer2, lecturer3, student1, student2])

            with closing(sqlite3.connect(db_path)) as db:
                c1 = db.execute("SELECT Id FROM CourseClasses WHERE LecturerEmail = ? ORDER BY Id",
                                (FIXTURE["accounts"]["lecturer"],)).fetchone()[0]
                c2 = db.execute("SELECT Id FROM CourseClasses WHERE LecturerEmail = ? ORDER BY Id",
                                ("gv_lethib@ictu.edu.vn",)).fetchone()[0]
                q1 = db.execute("SELECT Id FROM Questions WHERE SubjectId = "
                                "(SELECT SubjectId FROM CourseClasses WHERE Id = ?) AND IsApproved = 1 "
                                "AND (CourseClassId IS NULL OR CourseClassId = ?) ORDER BY Id LIMIT 1",
                                (c1, c1)).fetchone()[0]
                q2 = db.execute("SELECT Id FROM Questions WHERE SubjectId = "
                                "(SELECT SubjectId FROM CourseClasses WHERE Id = ?) AND IsApproved = 1 "
                                "AND (CourseClassId IS NULL OR CourseClassId = ?) ORDER BY Id LIMIT 1",
                                (c2, c2)).fetchone()[0]

            exam1, otp1 = create_exam(lecturer1, c1, q1, "T10 SignalR owner")
            exam2, _ = create_exam(lecturer2, c2, q2, "T10 SignalR other subject")
            trial = start_exam(student1, exam1, "DTC205122001", otp1)
            session_id, question_id = trial["sessionId"], trial["questions"][0]["id"]
            negotiate = httpx.post(url + "/examHub/negotiate?negotiateVersion=1")
            verify(negotiate.status_code == 401, f"Anonymous negotiate returned {negotiate.status_code}")
            from websockets.exceptions import InvalidStatus
            try:
                anonymous = connect(url.replace("http://", "ws://") + "/examHub", open_timeout=3)
            except InvalidStatus:
                pass
            else:
                anonymous.close()
                raise AssertionError("Anonymous WebSocket was accepted")

            monitor1 = connect_as(url, lecturer1)
            monitor2 = connect_as(url, lecturer2)
            monitor3 = connect_as(url, lecturer3)
            room = connect_as(url, student1)
            spy = connect_as(url, student2)
            peers.extend([monitor1, monitor2, monitor3, room, spy])
            for monitor in (monitor1, monitor2, monitor3):
                monitor.invoke("JoinLecturerMonitor")
            room.invoke("JoinExamRoom", exam1, "DTC205122001")
            room.invoke("JoinExamRoom", exam1, "DTC205122002", allowed=False)
            room.invoke("JoinLecturerMonitor", allowed=False)
            monitor1.invoke("JoinExamRoom", exam1, "DTC205122001", allowed=False)
            spy.invoke("JoinExamRoom", exam1, "DTC205122001", allowed=False)
            spy.invoke("JoinExamRoom", exam2, "DTC205122002", allowed=False)

            ignored = checked(student1.post("/api/AntiCheat/log-violation", json={
                "sessionId": session_id, "studentCode": "DTC205122001",
                "violationType": "WindowBlur", "details": "T10 synthetic alert"}))
            verify(ignored.get("ignored") is True, "WindowBlur ignored")
            with closing(sqlite3.connect(db_path)) as db:
                verify(db.execute("SELECT COUNT(*) FROM CheatingLogs WHERE ExamSessionId=?", (session_id,)).fetchone()[0] == 0, "Ignored event logged")
            for listener in (monitor1, monitor2, monitor3, spy):
                listener.expect_quiet(["OnViolationAlert"])
            checked(student1.post("/api/AntiCheat/log-violation", json={
                "sessionId": session_id, "studentCode": "DTC205122001",
                "violationType": "MonitoringBlockedApp", "monitoringApp": "calculator",
                "details": "T10 synthetic blocked app"}))
            with closing(sqlite3.connect(db_path)) as db:
                verify(db.execute("SELECT COUNT(*) FROM CheatingLogs WHERE ExamSessionId=?", (session_id,)).fetchone()[0] == 1, "Blocked log count")
            monitor1.expect_event("OnViolationAlert", session_id)
            monitor1.expect_quiet(["OnViolationAlert"])
            monitor2.expect_quiet(["OnViolationAlert"])
            monitor3.expect_quiet(["OnViolationAlert"])
            spy.expect_quiet(["OnViolationAlert"])

            monitor1.close()
            peers.remove(monitor1)
            monitor1 = connect_as(url, lecturer1)
            peers.append(monitor1)
            monitor1.invoke("JoinLecturerMonitor")
            checked(student1.post("/api/Student/submit-exam", json={
                "sessionId": session_id,
                "answers": [{"questionId": question_id, "selectedOption": "A"}]}))
            monitor1.expect_event("OnStudentSubmitted", session_id)
            monitor2.expect_quiet(["OnStudentSubmitted"])
            monitor3.expect_quiet(["OnStudentSubmitted"])
            spy.expect_quiet(["OnStudentSubmitted"])
            room.invoke("JoinExamRoom", exam1, "DTC205122001", allowed=False)
            checked(lecturer1.post(f"/api/Lecturer/exams/{exam1}/toggle-status", json={}))
            print("T10 PASS: anonymous/role/identity/subject isolation, real events and reconnect", flush=True)

            # Insert test-only accounts in the disposable SQLite database while idle.
            synthetic = [(f"DTC20519{index:04d}", f"dtc20519{index:04d}@ictu.edu.vn")
                         for index in range(1, 11)]
            with closing(sqlite3.connect(db_path, timeout=30)) as db:
                for code, email in synthetic:
                    db.execute('INSERT INTO Students (StudentCode, FullName, ClassCode) VALUES (?, ?, ?)',
                               (code, f"Synthetic {code}", "TEST"))
                    db.execute('INSERT INTO Users (Email, FullName, Role, StudentCode, AuthProvider, '
                               'Department, Title, IsActive, CreatedAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
                               (email, f"Synthetic {code}", "Student", code, "Google", "Test", "Student", 1,
                                "2026-11-21 00:00:00"))
                    db.execute('INSERT INTO ClassEnrollments (CourseClassId, StudentCode, StudentName, '
                               'AdministrativeClass, StudentEmail, EnrolledAt) VALUES (?, ?, ?, ?, ?, ?)',
                               (c1, code, f"Synthetic {code}", "TEST", email, "2026-11-21 00:00:00"))
                db.commit()
            participants = [("DTC205122001", student1), ("DTC205122002", student2)]
            for code, email in synthetic:
                c = login(url, email)
                participants.append((code, c))
                clients.append(c)
            load_exam, load_otp = create_exam(lecturer1, c1, q1, "T11 concurrent isolated")
            before = db_counts(db_path)
            started = time.perf_counter()
            with ThreadPoolExecutor(max_workers=len(participants)) as executor:
                futures = {executor.submit(start_exam, c, load_exam, code, load_otp): code
                           for code, c in participants}
                started_sessions = {futures[future]: future.result() for future in as_completed(futures)}
            start_latency = (time.perf_counter() - started) * 1000
            verify(len({s["sessionId"] for s in started_sessions.values()}) == len(participants),
                   "Concurrent starts must create distinct sessions")

            # Simultaneous duplicate requests for one student, others submit once.
            payloads = [(code, c, started_sessions[code]["sessionId"],
                         started_sessions[code]["questions"][0]["id"])
                        for code, c in participants]
            payloads.extend([payloads[0], payloads[0]])
            with ThreadPoolExecutor(max_workers=len(payloads) + 1) as executor:
                submissions = [executor.submit(submit_exam, c, session, question)
                               for _, c, session, question in payloads]
                backup_future = executor.submit(subprocess.run,
                    ["dotnet", str(published / "backend_api.dll"), "--db-backup", str(db_path),
                     str(runtime / "backup.db")], capture_output=True, text=True)
                results = [future.result() for future in submissions]
                backup_process = backup_future.result()
            print("T11 submit statuses:", {str(status): sum(r[0] == status for r in results)
                                         for status in set(r[0] for r in results)}, flush=True)
            verify(all(status in (200, 400, 409) for status, _, _ in results),
                   f"Unexpected submission errors: {results}")
            verify(sum(status == 200 for status, _, _ in results) == len(participants),
                   f"Wrong number of accepted submissions: {results}")
            verify(backup_process.returncode == 0,
                   f"Live backup failed: {backup_process.stdout} {backup_process.stderr}")
            after = db_counts(db_path)
            verify(after["ExamSessions"] - before["ExamSessions"] == len(participants),
                   f"Session row count mismatch: {before} -> {after}")
            verify(after["ExamAnswers"] - before["ExamAnswers"] == len(participants),
                   f"Answer row count mismatch: {before} -> {after}")
            with closing(sqlite3.connect(db_path)) as db:
                repeated = db.execute('SELECT StudentCode, COUNT(*) FROM ExamSessions WHERE ExamId = ? '
                                      'GROUP BY StudentCode HAVING COUNT(*) > 1', (load_exam,)).fetchall()
                verify(not repeated, f"Duplicate sessions: {repeated}")

            restore_path = runtime / "restored.db"
            subprocess.run(["dotnet", str(published / "backend_api.dll"), "--db-restore",
                            str(runtime / "backup.db"), str(restore_path)], check=True, capture_output=True)
            snapshot = db_counts(runtime / "backup.db")
            restored = db_counts(restore_path)
            verify(snapshot == restored, f"Restore mismatch: {snapshot} -> {restored}")
            for name in before:
                verify(before[name] <= snapshot[name] <= after[name],
                       f"Backup count out of live transaction range for {name}")

            target_session = started_sessions[participants[0][0]]["sessionId"]
            target_question = started_sessions[participants[0][0]]["questions"][0]["id"]
            lecturer_parallel = login(url, FIXTURE["accounts"]["lecturer"])
            clients.append(lecturer_parallel)
            def grade(client, score):
                response = client.post("/api/Lecturer/override-score", json={
                    "sessionId": target_session, "newScore": score,
                    "questionScores": [{"questionId": target_question, "score": score}],
                    "lecturerFeedback": f"T11 score {score}"})
                return response.status_code, response.text[:220]

            with ThreadPoolExecutor(max_workers=2) as executor:
                grading = list(executor.map(lambda pair: grade(*pair),
                                            [(lecturer1, 2), (lecturer_parallel, 8)]))
            verify(all(status == 200 for status, _ in grading), f"Concurrent grading failed: {grading}")
            with closing(sqlite3.connect(db_path)) as db:
                score = db.execute("SELECT Score FROM ExamSessions WHERE Id = ?", (target_session,)).fetchone()[0]
                answer = db.execute("SELECT LecturerScore FROM ExamAnswers WHERE ExamSessionId = ?",
                                    (target_session,)).fetchone()[0]
                audits = db.execute("SELECT BeforeJson, AfterJson FROM ExamSessionAudits "
                                    "WHERE ExamSessionId = ? ORDER BY Id", (target_session,)).fetchall()
                verify(len(audits) == 2 and score in (2, 8) and answer == score,
                       f"Concurrent grades inconsistent: session={score}, answer={answer}, audits={len(audits)}")
                prior = json.loads(audits[0][1])
                later = json.loads(audits[1][0])
                verify(prior["Score"] == later["Score"] and
                       prior["Answers"] == later["Answers"],
                       "Concurrent grading audit history is not sequential")
                verify(json.loads(audits[1][1])["Score"] == score,
                       "Final audit snapshot does not match stored grade")
            final = db_counts(db_path)
            measure("T11 submission HTTP latency", [latency for _, latency, _ in results])
            print("T11 start batch elapsedMs:", round(start_latency, 1))
            print("T11 grade HTTP statuses:", [status for status, _ in grading])
            print("T11 row counts:", json.dumps({"before": before, "backup": snapshot,
                                                 "afterSubmissions": after, "final": final}))
            print(f"T11 PASS: {len(participants)} students, {len(results)} submit requests, "
                  "2 concurrent grade writes, live backup/restore, integrity and FK", flush=True)
        except Exception:
            print("Test server log tail:\n" + "\n".join(log_file.read_text(encoding="utf-8", errors="replace")
                  .splitlines()[-28:]), file=sys.stderr)
            raise
        finally:
            for peer in peers:
                try:
                    peer.close()
                except Exception:
                    pass
            for client in clients:
                client.close()
            server.terminate()
            try:
                server.wait(timeout=10)
            except subprocess.TimeoutExpired:
                server.kill()
                server.wait(timeout=5)


if __name__ == "__main__":
    main()
