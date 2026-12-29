import { readWay, type Way } from "./words";

/*
 * Skills to look for in an ad by name. Commas part the terms and "=" the ways
 * of writing one, so an ad's "K8s" is met by a resume's "Kubernetes". A "!"
 * marks a name that is also an ordinary word (`readWay`).
 *
 * The list doesn't have to be complete: `readAd` also finds what follows
 * "experience with", short bullets, names and abbreviations, and every skill
 * on the person's own resumes. What only this list can do is the "=".
 */
const TERMS = `
JavaScript = JS = ECMAScript, TypeScript, Python, Java, C#, C++, !C, !Go = Golang, !Rust, Ruby, PHP, Kotlin, !Swift, Scala, !R, Perl, Objective-C, MATLAB, Bash = Shell scripting = Shell scripts, PowerShell, SQL, HTML = HTML5, CSS = CSS3, !Sass = SCSS
React = React.js = ReactJS, React Native, Next.js = NextJS, Vue = Vue.js = VueJS, Angular = AngularJS, Svelte, Node.js = NodeJS = Node, Express.js, Django, Flask, FastAPI, Ruby on Rails = Rails = RoR, Spring Boot = Spring Framework, Laravel, .NET = Dotnet = ASP.NET, jQuery, Tailwind = Tailwind CSS, WordPress, Shopify, Webpack
PostgreSQL = Postgres, MySQL, SQL Server = MSSQL, MongoDB = Mongo, Redis, SQLite, Elasticsearch, DynamoDB, Snowflake, BigQuery, NoSQL, Databases, Data modeling, ETL
AWS = Amazon Web Services, Azure, GCP = Google Cloud = Google Cloud Platform, Kubernetes = K8s, Docker, Terraform, Ansible, Jenkins, GitHub Actions, CI/CD = CICD = Continuous integration = Continuous delivery = Continuous deployment, DevOps, Linux = Unix, Git, Kafka, RabbitMQ, Microservices, Serverless, Networking, Active Directory, Cybersecurity = Information security = InfoSec
!REST = RESTful = REST APIs, GraphQL, gRPC, APIs, WebSockets, OAuth
Front end = Frontend, Back end = Backend, Full stack = Fullstack, Web development, Mobile development, Unit testing = Unit tests, Test automation = Automated testing, QA = Quality assurance, Playwright, Cypress, Selenium, Jest, TDD = Test driven development, Code review, Debugging, Agile, Scrum, Kanban, Jira, Confluence, Accessibility = a11y = WCAG, UX = User experience, UI = User interface, Responsive design, SEO = Search engine optimization
Machine learning = ML, Artificial intelligence = AI, Deep learning, NLP = Natural language processing, LLMs = Large language models, Computer vision, PyTorch, TensorFlow, Pandas, NumPy, Statistics, Data analysis = Data analytics, Data visualization, Tableau, Power BI = PowerBI, Looker
Microsoft Office = MS Office = Office 365 = Microsoft 365, !Excel = Microsoft Excel = MS Excel, !Word = Microsoft Word = MS Word, PowerPoint, !Outlook, SharePoint, Google Workspace = G Suite = Google Docs, QuickBooks, Salesforce, HubSpot, SAP, Oracle, NetSuite, CRM = Customer relationship management, ERP = Enterprise resource planning, !POS = Point of sale, Figma, Photoshop, Illustrator, InDesign, Adobe Creative Suite = Adobe Creative Cloud = Creative Cloud, AutoCAD, SolidWorks, Revit, CAD = Computer aided design
Project management, Program management, Product management, People management, Team leadership = Lead a team, Leadership, Mentoring = Mentorship, Communication, Public speaking, Problem solving, Time management, Teamwork, Attention to detail = Detail oriented, Stakeholder management, Change management, Risk management, Negotiation, Budgeting = Budgets, Forecasting, Scheduling, Technical writing, Copywriting, Editing, Recruiting = Recruitment, Onboarding, !HR = Human resources
Customer service = Customer support = Client service, Sales, Business development, Account management, Cold calling, Marketing, Social media, Email marketing, Content strategy, Merchandising, Cash handling, Inventory management = Inventory control, Supply chain, Procurement = Purchasing, Logistics, Shipping and receiving, Warehouse, Order fulfillment
Accounting, Bookkeeping, Accounts payable = !AP, Accounts receivable = !AR, Payroll, Financial reporting, Financial analysis, Financial modeling, GAAP, Auditing, Tax preparation, Data entry, Compliance
Forklift, Welding = Welder, MIG, TIG, Machining, CNC = Computer numerical control, Blueprint reading = Read blueprints, Carpentry, Plumbing, HVAC = Heating and cooling, Preventive maintenance = Preventative maintenance, Quality control = QC, !Lean = Lean manufacturing, Six Sigma, 5S, 3D printing, Assembly, Soldering, OSHA, CDL = Commercial driver's license
Patient care, CPR = Cardiopulmonary resuscitation, First aid, BLS = Basic life support, Phlebotomy, EHR = EMR = Electronic health records = Electronic medical records, HIPAA, Medication administration, Food safety, ServSafe, Food preparation = Food prep, Curriculum development = Curriculum design, Lesson planning = Lesson plans, Classroom management
English, Spanish, French, German, Portuguese, Mandarin, Cantonese, Japanese, Korean, Arabic, Bilingual, American Sign Language = ASL
`;

export const KNOWN_TERMS: { label: string; ways: Way[] }[] = TERMS.trim()
  .split(/[,\n]/)
  .map((term) => {
    const written = term.split("=").map((way) => way.trim());
    return {
      label: written[0].replace(/^!/, ""),
      ways: written.map(readWay),
    };
  });
