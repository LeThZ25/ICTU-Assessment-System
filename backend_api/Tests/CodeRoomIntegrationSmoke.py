"""End-to-end HTTP contract cases against an isolated Development SQLite database."""

from datetime import datetime, timedelta, timezone
import io
import sqlite3
import zipfile

import httpx


def verify_code_room(url, lecturer, student, fixture, db_path):
    def result(response, expected=200, code=None):
        try:
            data = response.json()
        except ValueError:
            data = {}
        assert response.status_code == expected, (
            response.request.method, response.request.url.path, response.status_code, expected, data
        )
        if code:
            assert data.get('code') == code, (code, data)
        return data

    def upload(room_id, name, content):
        return student.post('/api/Student/submit-code-file', data={'sessionId': str(room_id)},
                            files={'file': (name, content, 'application/octet-stream')})

    def make_zip(entries):
        buf = io.BytesIO()
        with zipfile.ZipFile(buf, 'w', zipfile.ZIP_DEFLATED) as archive:
            for name, contents in entries:
                archive.writestr(name, contents)
        return buf.getvalue()

    with httpx.Client(base_url=url, timeout=55) as other_lecturer:
        result(other_lecturer.post('/api/Auth/login', json={
            'email': fixture['accounts']['lecturerOtherOwner']}))
        subject_id = fixture['subjectId']
        class_id = fixture['courseClassId']
        assessment_list = result(lecturer.get(f'/api/Lecturer/subjects/{subject_id}/in-class-assessments'))
        credits = assessment_list['totalCredits']
        assessments = assessment_list['assessments']
        if assessments:
            assert len(assessments) == credits and abs(sum(a['weightPercentage'] for a in assessments) - 100) < .05, (
                'Test fixture has an incomplete in-class-assessment matrix', assessment_list)
        else:
            weights = [round(100 / credits, 1)] * credits
            weights[-1] = round(100 - sum(weights[:-1]), 1)
            for index, weight in enumerate(weights):
                assessment = result(lecturer.post(f'/api/Lecturer/subjects/{subject_id}/in-class-assessments',
                    json={'title': f'Contract code room {index + 1}', 'assessmentType': 'CodingPractice',
                          'durationMinutes': 30, 'weightPercentage': weight, 'isActive': True}))
                assessments.append(assessment['assessment'])

        assessment_id = assessments[0]['id']

        def publish():
            payload = {'courseClassId': class_id, 'ipPolicy': 'any'}
            data = result(lecturer.post(f'/api/Lecturer/in-class-assessments/{assessment_id}/sessions',
                                        json=payload))['session']
            assert data['sessionOtp'].isdigit() and len(data['sessionOtp']) == 6
            assert data['status'] == 'Published' and data['submissionDeadlineUtc']
            return data

        room = publish()
        room_id, original_otp = room['id'], room['sessionOtp']
        room_path = f'/api/Lecturer/exam-room-sessions/{room_id}'
        student_status = f'/api/Student/exam-room-sessions/{room_id}/status'
        result(other_lecturer.get(room_path), 403, 'FORBIDDEN')
        result(other_lecturer.post(f'{room_path}/reissue-otp'), 403, 'FORBIDDEN')
        result(lecturer.post(f'/api/Lecturer/in-class-assessments/{assessment_id}/sessions',
                             json={'courseClassId': class_id, 'ipPolicy': 'any'}), 409, 'SESSION_ALREADY_OPEN')
        listed = result(student.get('/api/Student/exam-room-sessions'))
        assert any(s['id'] == room_id for s in listed['sessions'])
        before = result(student.get(student_status))
        assert not before['joined'] and not before['canSubmit']
        result(upload(room_id, 'before.py', b'print(1)'), 403, 'NOT_JOINED')

        rotated = result(lecturer.post(f'{room_path}/reissue-otp'))
        assert rotated['sessionOtp'] != original_otp and rotated['submissionDeadlineUtc'] == room['submissionDeadlineUtc']
        join_path = '/api/Student/join-exam-room'
        result(student.post(join_path, json={'sessionId': room_id, 'otp': original_otp}), 401, 'OTP_INVALID')
        accepted = result(student.post(join_path, json={'sessionId': room_id, 'otp': rotated['sessionOtp']}))
        assert accepted['resumed'] is False and accepted['session']['status'] == 'InProgress'
        resumed = result(student.post(join_path, json={'sessionId': room_id, 'otp': original_otp}))
        assert resumed['resumed'] is True
        active = result(student.get(student_status))
        assert active['joined'] and active['canSubmit'] and active['submission'] is None
        print('PASS T07/T08 room identity, ownership, publish, OTP rotation, resume, server deadline', flush=True)

        result(upload(room_id, 'wrong.exe', b'not source'), 400, 'VALIDATION')
        result(upload(room_id, 'empty.py', b''), 400, 'VALIDATION')
        result(upload(room_id, 'large.py', b'A' * (2097152 + 1)), 413, 'FILE_TOO_LARGE')
        result(upload(room_id, 'unsafe.zip', make_zip([('../escape.py', 'print(1)')])),
               400, 'ZIP_PATH_TRAVERSAL')
        result(upload(room_id, 'no-source.zip', make_zip([('readme.txt', 'missing code')])),
               400, 'ZIP_NO_SOURCE')
        data = b'print("contract submission")\n'
        first = result(upload(room_id, 'main.py', data))['submission']
        sub_id = first['id']
        assert first['examRoomSessionId'] == room_id and first['status'] == 'PendingGrading'
        assert first['studentCode'] == fixture['accounts']['studentCode']
        result(upload(room_id, 'again.py', b'print(2)'), 409, 'ALREADY_SUBMITTED')
        submitted_status = result(student.get(student_status))
        assert submitted_status['roomAttempt'] == 1
        assert submitted_status['submission']['id'] == sub_id and not submitted_status['canSubmit']
        all_subs = result(lecturer.get(f'{room_path}/code-submissions'))['submissions']
        assert len(all_subs) == 1 and all_subs[0]['id'] == sub_id
        result(other_lecturer.get(f'{room_path}/code-submissions'), 403)
        result(other_lecturer.get(f'/api/Lecturer/code-submissions/{sub_id}/file'), 403, 'FORBIDDEN')
        response = lecturer.get(f'/api/Lecturer/code-submissions/{sub_id}/file')
        assert response.status_code == 200 and response.content == data

        grade_url = f'/api/Lecturer/code-submissions/{sub_id}'
        result(other_lecturer.post(grade_url + '/confirm', json={'score': 8}), 403, 'FORBIDDEN')
        graded = result(lecturer.post(grade_url + '/confirm', json={'score': 8.5,
                                                                  'feedback': 'Contract review'}))['submission']
        assert graded['score'] == 8.5 and graded['status'] == 'LecturerConfirmed'
        result(lecturer.post(grade_url + '/confirm', json={'score': 7}), 409, 'SCORE_LOCKED')
        assert result(student.get(student_status))['submission']['score'] == 8.5
        result(lecturer.post(grade_url + '/reopen'))
        assert result(student.get(student_status))['roomAttempt'] == 2
        assert result(student.get(student_status))['canSubmit']
        second = result(upload(room_id, 'revised.py', b'print("revised")\n'))['submission']
        assert second['id'] != sub_id
        assert result(student.get(student_status))['roomAttempt'] == 2
        history = result(lecturer.get(f'{room_path}/code-submissions'))['submissions']
        assert len(history) == 2 and {s['status'] for s in history} == {'Reopened', 'PendingGrading'}
        assert any(s['id'] == sub_id and s['score'] == 8.5 for s in history)
        print('PASS T09 validation, ZIP safety, upload/download, scope, grade lock, reopen, resubmit', flush=True)

        result(lecturer.post(room_path + '/close'))
        result(student.post(join_path, json={'sessionId': room_id, 'otp': rotated['sessionOtp']}),
               409, 'SESSION_NOT_OPEN')
        result(upload(room_id, 'closed.py', b'print(3)'), 409, 'SESSION_NOT_OPEN')
        result(lecturer.post(room_path + '/reissue-otp'), 409, 'SESSION_EXPIRED')

        expired = publish()
        expired_id = expired['id']
        with sqlite3.connect(db_path) as db:
            db.execute('UPDATE ExamRoomSessions SET OtpExpiresAtUtc = ? WHERE Id = ?',
                       ((datetime.now(timezone.utc) - timedelta(minutes=2)).replace(tzinfo=None), expired_id))
        result(student.post(join_path, json={'sessionId': expired_id, 'otp': expired['sessionOtp']}),
               401, 'OTP_EXPIRED')
        renewed = result(lecturer.post(f'/api/Lecturer/exam-room-sessions/{expired_id}/reissue-otp'))
        result(student.post(join_path, json={'sessionId': expired_id, 'otp': renewed['sessionOtp']}))
        with sqlite3.connect(db_path) as db:
            db.execute('UPDATE ExamRoomSessions SET SubmissionDeadlineUtc = ? WHERE Id = ?',
                       ((datetime.now(timezone.utc) - timedelta(minutes=2)).replace(tzinfo=None), expired_id))
        expired_status = result(student.get(f'/api/Student/exam-room-sessions/{expired_id}/status'))
        assert expired_status['canSubmit'] is False
        result(upload(expired_id, 'late.py', b'print(4)'), 409, 'SESSION_EXPIRED')
        result(student.post(join_path, json={'sessionId': expired_id, 'otp': renewed['sessionOtp']}),
               409, 'SESSION_EXPIRED')
        print('PASS T08/T09 close, expired OTP, reissue, and server-expired submission', flush=True)
        result(lecturer.post(f'/api/Lecturer/exam-room-sessions/{expired_id}/close'))
        return assessment_id
