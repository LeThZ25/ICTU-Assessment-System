"""Run the Windows Chromium/HTTP fixture against a loopback Module 3 double."""
import csv
import json
import os
from pathlib import Path
import subprocess
import tempfile
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer


class Module3(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def do_POST(self):
        if self.headers.get("Transfer-Encoding") == "chunked":
            raw = bytearray()
            while size := int(self.rfile.readline().strip(), 16):
                raw.extend(self.rfile.read(size))
                self.rfile.readline()
            self.rfile.readline()
        else:
            raw = self.rfile.read(int(self.headers.get("Content-Length", "0")))
        if self.path == "/api/questions/generate-matrix":
            body = {"questions": [
                {"type": "multiple_choice", "question": "Which SQL keyword filters rows before aggregation?",
                 "options": ["WHERE", "UNION", "ORDER BY", "SET"], "correct_answer": "A",
                 "expected_answer": "WHERE applies the predicate."},
                {"type": "multiple_choice", "question": "What uniquely identifies each record in a table?",
                 "options": ["Primary key", "Foreign key", "Trigger", "View"], "correct_answer": "A",
                 "expected_answer": "The primary key uniquely identifies a row."},
                {"type": "essay", "question": "Explain atomicity and rollback in a bank transfer example.",
                 "expected_answer": "Both updates must succeed together or both must be rolled back."}]}
        elif self.path == "/api/rubrics/generate":
            req = json.loads(raw)
            points = req["max_score"]
            body = {"rubric": {"max_score": points, "criteria": [{
                "name": "Atomicity", "max_points": points, "key_points": [req["expected_answer"]],
                "levels": [{"label": label, "points": score, "descriptor": label + " transaction explanation"}
                           for label, score in [("Full", points), ("Partial", points/2), ("Missing", 0)]]}]}}
        elif self.path == "/api/rubrics/validate":
            body = {"valid": True}
        else:
            self.send_error(503)
            return
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.end_headers()
        self.wfile.write(json.dumps(body).encode())


with tempfile.TemporaryDirectory() as folder, ThreadingHTTPServer(("127.0.0.1", 0), Module3) as server:
    threading.Thread(target=server.serve_forever, daemon=True).start()
    url = f"http://127.0.0.1:{server.server_port}"
    env = dict(os.environ, AiService__PrimaryUrl=url, AiService__LocalFallbackUrl=url,
               Logging__LogLevel__Default="None", ICTU_CSV_DOWNLOADS=folder)
    run = subprocess.run(["powershell", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File",
                          str(Path(__file__).with_name("AuthenticatedDemoSmoke.ps1"))], env=env)
    server.shutdown()
    if run.returncode:
        raise SystemExit(run.returncode)
    for prefix, width in [("BangDiem", 12), ("BaoCao_CLO", 6)]:
        file, = Path(folder).glob(prefix + "*.csv")
        with file.open(encoding="utf-8-sig", newline="") as stream:
            rows = list(csv.reader(stream, strict=True))[5:]
        assert len(rows) >= 2 and all(len(row) == width for row in rows)
        if width == 12:
            assert rows[1][7] == "8.5" and rows[1][11] == 'Review, "OK"\nLine two'
        else:
            assert rows[1][0] == "CLO1" and rows[1][4] == "100%" and rows[2][4] == ""
        print("PASS: CSV parsed from Chromium download", prefix)
