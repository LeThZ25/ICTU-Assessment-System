H01. Application Development 

UNIVERSITY OF INFORMATION AND COMMUNICATION TECHNOLOGY **FACULTY OF . . . . . . . . . . . . . .** 

**SOCIALIST REPUBLIC OF VIETNAM Independence - Freedom - Happiness** 

# **GRADUATION PROJECT / THESIS PROPOSAL** 

DRAFT - PROPOSED CONTENT 

# **1. Student Information** 

Full name: Dương Lê Thưởng Student ID: DTC235340030 Class: CNTT K22B QT Phone: . . . . . . . . . . Email: . . . . . . . . . . 

# **2. Supervisor Information** 

Full name: Nguyễn Toàn Thắng Academic rank / degree: PhD Faculty: Information Technology Department: Networks and Information Security Phone: 0987.505.245 Email: thangnt@ictu.edu.vn 

**3. Project / Thesis Title: Development of an LCMS for Blended Learning at the Academy of International Education** 

# **4. Duration** 

10 weeks, from . . . . . . . . . . to . . . . . . . . . . . 

# **5. Objectives** 

- Analyze and specify the conventional LCMS workflows for administrators and teachers supporting blended learning at the Academy of International Education. 

- Design and implement course and lesson content management, question banks, rubrics, assessment assignments, grading workflows and shared platform services. 

- Provide documented integration interfaces for the AI agent module and the student desktop LMS, then verify independent and integrated workflows. 

1 

H01. Application Development 

# **6. Competency Requirements** 

|**CLO**<br>**Code**|**CLO Description**|**%**<br>**CLO**|**PI**<br>**Code**|**PI Description**|**% PI**|
|---|---|---|---|---|---|
||||1.1|Describe business processes|5|
|1|Analyze software<br>requirements|20|1.2|Describe functional and non-functional requirements|5|
||||1.3|Develop use case diagrams and use case specifications|10|
||Di f||2.1|Design data structures|15|
|2|esgn sotware<br>solutions|30|2.2|Design software architecture|10|
||||2.3|Design user interface mockups|5|
||||3.1|Implement the data layer|5|
|3|Use a development<br>tl t imlmnt|40|3.2|Implement all components specified in the architecture|5|
||oo o pee<br>software||3.3|Implement use cases / functional requirements|20|
||||3.4|Implement non-functional requirements|10|
|4|Deploy software for<br>il i|10|4.1|Deploy software outside the development environment<br>(localhost, hosting, cloud, etc.)|5|
||tra operaton||4.2|Create an appropriate amount of test data|5|



# **7. Product Requirements** 

# **a. Summary of Graduation Project / Thesis Product Requirements** 

This project develops the conventional LCMS and the proposed shared services of a larger AI-integrated LMS/LCMS for the Academy of International Education. The teacher-facing system will manage course and lesson structures, learning resources, fixed essay question banks, rubrics, assessment settings, submissions, grading and progress information; administrators will manage users and permissions. It will distinguish home assessment from controlled classroom examination policies. Dương Quốc Toản will implement AI question drafting, grading support and text-based Understanding assessments; Phạm Hồng Ngọc Kiên will implement the student desktop application and its examination mode. This project will expose documented content, assessment, session and result interfaces to those components. AI implementation and desktop environment controls remain with the respective student projects. Proposed deliverables include source code, schema/migrations, test data, an operational demonstration and installation/API documentation. 

# **b. Detailed Requirements** 

2 

H01. Application Development 

|**PI**<br>**Code**|**Minimum Requirements**|
|---|---|
|1.1|Model administrator and teacher workflows for course/lesson authoring, resource<br>publication, question/rubric management, assessment assignment, submission review<br>and grade release.<br>Show how home Knowing/Understanding assessments and controlled classroom<br>examinations interact with the other two components.|
|1.2|Specify users/roles, course and lesson structures, resources, fixed essay questions,<br>rubrics, assessment configuration, submissions, feedback and progress views.<br>Define authorization, publication/versioning, data consistency, audit and recovery<br>requirements; distinguish confirmed needs from proposed technical rules.|
|1.3|Produce use case diagrams and specifications for course authoring, content publication,<br>assessment assignment, manual grading, approved AI suggestion import and result<br>release.<br>Include unauthorized access, unpublished material, failed AI calls, changed assessment<br>versions and duplicate result submissions.|
|2.1|Design users, course membership, lessons, resource versions, questions, rubrics,<br>assignments, examination policies, sessions, submissions, grades and integration<br>references.<br>Use stable identifiers and version references across components; distinguish<br>provisional AI suggestions from teacher-approved results.|
|2.2|Design the teacher/admin application, service layer and persistence boundaries, with<br>API contracts for the AI service and student desktop client.<br>Document authentication/authorization responsibilities, errors, repeated requests and<br>mocks so each student can demonstrate their work independently.|
|2.3|Provide interface mockups for course/lesson editing, resource publication, question/<br>rubric editing, assessment setup, submission review and AI suggestion approval.<br>Make home-assessment and classroom-examination policies visible to teachers without<br>conflating them.|
|3.1|Implement schema/migrations, data access, constraints and reusable demonstration<br>data for the proposed LCMS entities.<br>Check relationship integrity and preserve the assessment/question/rubric versions used<br>for each attempt.|
|3.2|Implement the application components according to the documented architecture, with<br>independently replaceable AI and desktop integration adapters.<br>Keep conventional course/content/assessment workflows operational when the AI<br>service is unavailable.|
|3.3|Implement the specified teacher/admin LCMS workflows and shared APIs for<br>published lessons, fixed essay assignments, assessment sessions, submissions and<br>results.<br>Demonstrate integration of an AI-generated question draft and scoring suggestion, plus<br>a student desktop submission, using live components or explicitly identified mocks.|



3 

H01. Application Development 

|**PI**<br>**Code**|**Minimum Requirements**|
|---|---|
|3.4|Implement and test role/ownership checks, input validation, audit events, consistent<br>updates and duplicate-request handling.<br>Protect classroom assessment material and answer references according to server-side<br>release/session rules; document security and recovery limits.|
|4.1|Deploy a demonstrable LCMS outside the development workflow with repeatable<br>configuration and documented integration endpoints.<br>Provide installation, backup/restore and teacher/admin usage instructions; report the<br>actual deployment environment used.|
|4.2|Create an appropriate, documented set of synthetic users, courses, lessons, assessments<br>and submissions covering normal and error workflows.<br>Record expected and observed integration outcomes without asserting unmeasured<br>scalability or real institutional adoption.|



# **8. Report Requirements** 

The report must meet the following requirements: 

- Written independently by the student 

- Organized logically with a structure that meets the requirements 

- Complies with the university’s template and formatting requirements 

- Contains no spelling errors 

- Contains no copyright-infringing content 

- Complies with the university’s anti-plagiarism regulations. 

# **Report Structure:** 

**Chapter 1. Theoretical Background** (Main technologies used in the project) 

**Chapter 2. System Investigation and Analysis Chapter 3. System Design Chapter 4. Deployment** 

(Installation, protection, trial operation, and user documentation) 

4 

H01. Application Development 

# **9. Work Schedule** 

|**No.**|**Period**|**Tasks**|**Expected Results**|
|---|---|---|---|
|1|Week 1|Analyze shared project scope and<br>administrator/teacher workflows;<br>agree component responsibilities.|Draft LCMS requirements, role matrix<br>and integration boundary.|
|2|Week 2|Specify use cases, assessment<br>modes and the first shared API<br>contract with the other students.|Use case specifications and versioned<br>integration contract draft.|
|3|Week 3|Design data structures, architecture<br>and teacher/admin mockups.|Schema, component design and interface<br>mockups.|
|4|Week 4|Implement users/roles, course<br>structures, lessons and resource<br>publication.|Demonstrable conventional<br>content-management workflow.|
|5|Week 5|Implement fixed essay question<br>banks, rubrics and assessment<br>assignment settings.|Teacher-controlled question/rubric and<br>assessment workflows.|
|6|Week 6|Implement submissions, grading,<br>result release and progress views.|End-to-end conventional assessment<br>workflow.|
|7|Week 7|Implement shared content/session/<br>result APIs and adapters for AI<br>suggestions.|Documented endpoints, mock services<br>and contract checks.|
|8|Week 8|Integrate with the AI module and<br>student desktop client; exercise<br>both assessment modes.|Integrated workflow evidence and<br>tracked interface defects.|
|9|Week 9|Test authorization, publication/<br>session rules, data consistency and<br>recovery.|Test report, corrected defects and<br>deployment candidate.|
|10|Week 10|Deploy the demonstration,<br>complete the report and prepare the<br>independent defense.|Runnable LCMS, source code,<br>installation/API guides and final draft<br>report.|



_Thai Nguyen, . . . . . . . . . ._ 

# **HEAD OF DEPARTMENT** 

# **SUPERVISOR** 

Nguyễn Toàn Thắng 

5 

