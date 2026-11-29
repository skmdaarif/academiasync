# 🎓 AcademiaSync (v3.0.0)

> **Universal Academic Performance Hub, CGPA Optimization Engine, College Timetable & Attendance Suite**

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](./LICENSE)
[![React](https://img.shields.io/badge/React-19.2-61DAFB?logo=react&logoColor=black)](https://react.dev)
[![TypeScript](https://img.shields.io/badge/TypeScript-6.0-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org)
[![Vite](https://img.shields.io/badge/Vite-8.3-646CFF?logo=vite&logoColor=white)](https://vite.dev)
[![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-v4-06B6D4?logo=tailwindcss&logoColor=white)](https://tailwindcss.com)
[![Express](https://img.shields.io/badge/Express-5.2-000000?logo=express&logoColor=white)](https://expressjs.com)
[![SQLite](https://img.shields.io/badge/SQLite-3.46+-003B57?logo=sqlite&logoColor=white)](https://www.sqlite.org)

---

## 📖 Overview

**AcademiaSync** is a full-stack, local-first academic operating system engineered specifically for college and university students worldwide. It combines real-time lecture tracking, timetable PDF scanning, an intelligent attendance engine with **Safe Bunk Capacity** and **Shortage Recovery**, institutional **Day Order Swaps**, live **WebCal Calendar Sync**, real-time **Schedule Clash Detection**, and a comprehensive **Academic Performance & CGPA Optimization Hub**.

With v3.0.0, AcademiaSync introduces a universal grade engine supporting both **10-point** and **4-point** grade scales, customizable Continuous Assessment (CA) rules (*Best N of M*, *Hybrid Conditional*), Theory vs. Practical exam splits for Mid-Terms (MTT) and End-Terms (ETT), a dynamic **Attendance Marks Ladder**, an interactive **What-If Attendance Simulator**, **4-Stage Task Kanban with CA Scoring**, **256-bit AES-GCM Encrypted Backups**, and **Mode-Specific Authentication** (case-sensitive usernames for offline desktop, email for web) protected by **6-Digit Security PINs**.

Running on a **zero-configuration embedded SQLite engine** (`better-sqlite3` and native Tauri SQLite), you can clone and run AcademiaSync on a personal laptop without setting up external database servers or cloud accounts.

---

## 🖥️ Setup Guide

Follow the instructions below for your operating system (Windows, macOS, or Linux). This guide covers everything from a brand-new, freshly installed system to running the application.

---

### 🪟 Windows (Windows 10 / 11)

On a freshly installed Windows machine, no developer tools are pre-installed. You can install everything via the terminal or with visual graphical installers:

#### Option A: Fast Setup via Windows Terminal / PowerShell (Recommended)
1. Press `Win + X` and select **Terminal** (or **PowerShell**).
2. Install **Git** and **Node.js LTS** using the built-in Windows Package Manager (`winget`):
   ```powershell
   winget install --id Git.Git -e --source winget
   winget install --id OpenJS.NodeJS.LTS -e --source winget
   ```
3. **Close and reopen PowerShell** so your system recognizes the newly installed `git` and `node` commands.
4. Verify the installations:
   ```powershell
   node -v
   npm -v
   git --version
   ```

#### Option B: Setup via Official Web Installers
1. **Install Git**: Download the 64-bit installer from [git-scm.com/download/win](https://git-scm.com/download/win). Follow the setup wizard (default options are recommended).
2. **Install Node.js**: Download the **LTS (Long Term Support)** installer from [nodejs.org](https://nodejs.org). Run the `.msi` installer. On the *"Tools for Native Modules"* screen, ensure the box to install Python/build tools is checked.
3. Open **Command Prompt** or **PowerShell** and verify with `node -v` and `git --version`.

---

### 🍎 macOS (Apple Silicon M1/M2/M3/M4 or Intel)

On a freshly installed Mac:

1. Open **Terminal** (Press `Cmd + Space`, type `Terminal`, and press `Enter`).
2. Install **Apple Command Line Tools** (provides Git, C++, and build compilers):
   ```bash
   xcode-select --install
   ```
   *A software update popup will appear—click **Install** and wait for it to complete.*

3. Install **Node.js LTS**:
   - **Via Official Package**: Download and run the macOS `.pkg` installer from [nodejs.org](https://nodejs.org).
   - **Via Homebrew** (alternative):
     ```bash
     # Install Homebrew if you don't have it
     /bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"
     
     # Install Node.js
     brew install node
     ```
4. Verify the installation:
   ```bash
   node -v
   npm -v
   git --version
   ```

---

### 🐧 Linux (Ubuntu / Debian / Fedora / Arch)

On a fresh Linux installation, open a terminal window:

#### Ubuntu / Debian / Linux Mint:
```bash
# 1. Update repository indices and install standard build tools & git
sudo apt update
sudo apt install -y curl git build-essential python3

# 2. Install Node.js LTS (v20 or v22) via official NodeSource repository
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt install -y nodejs

# 3. Verify versions
node -v
npm -v
git --version
```

#### Fedora / RHEL:
```bash
sudo dnf install -y git gcc gcc-c++ make python3 nodejs
```

#### Arch Linux:
```bash
sudo pacman -Syu --noconfirm git base-devel nodejs npm
```

---

## 🚀 Running AcademiaSync

Once Git and Node.js are installed on your system:

### Step 1: Get the Code

#### Using Git (Terminal):
```bash
git clone https://github.com/skmdaarif/academiasync.git
cd academiasync
```

#### Without Git (Download ZIP):
1. Click the green **Code** button at the top of the GitHub repository page.
2. Click **Download ZIP**.
3. Extract the ZIP file into a folder on your computer (e.g. `Downloads/academiasync` or `Desktop/academiasync`).
4. Open your terminal / Command Prompt inside that extracted folder.

---

### Step 2: Install Project Dependencies
Run the following command in the project folder:
```bash
npm install
```
> [!NOTE]
> This command downloads all required frontend packages (React 19, Vite, Tailwind CSS v4, Lucide icons) and backend modules (`better-sqlite3`, Express).

---

### Step 3: Launch the Development Server
```bash
npm run dev
```

This single command starts both:
- **Backend API Server**: Runs on `http://localhost:5001` with the local SQLite database.
- **Frontend Web Client**: Runs on `http://localhost:5173` with instant Hot Module Replacement (HMR).

---

### Step 4: Open in Your Browser
Open your browser and navigate to:
```
http://localhost:5173
```

- **Instant Demo**: Click **"🚀 Try Demo Schedule"** on the welcome screen to test drive a pre-populated semester with attendance records, timetable slots, assignments, and exams.
- **Your Own Profile**: Click **"Create Profile"** to select your university, branch, degree, current semester, and semester start date.

---

## 🏗️ Production Build & Automated Testing

### Run Full Test Suite
AcademiaSync includes a comprehensive end-to-end and unit test suite covering schedule collision algorithms, 256-bit AES-GCM cryptography, RFC 5545 iCalendar streams, database migrations, and live HTTP API flows:

```bash
npm test
```

### Build & Run Production Server
To create an optimized production build and serve the application and REST API together on a single port:

```bash
# Build the production frontend bundle
npm run build

# Start the full-stack server
npm start
```
The application will be live at **`http://localhost:5001`**.

---

## ✨ Key Features in v3.0.0

### 1. 🎓 Universal Academic Performance & CGPA Optimization Hub
- **Universal Grading Scales**: Complete support for both **10-point scale** (O, A+, A, B+, B, C, P, F) and **4-point scale** (A, A-, B+, B, B-, C+, C, D, F) with customizable threshold boundaries and target CGPA goals.
- **Dynamic Continuous Assessment (CA) Engine**:
  - **All Mandatory**: All assignments/quizzes count towards internal marks.
  - **Best N of M**: Automatically drops lowest scores to maximize grade outcomes.
  - **Hybrid Conditional**: Mark critical deliverables (e.g. *"Term Project"*) as non-droppable, with the Best N rule applied across the remaining CAs.
- **Theory vs. Practical Splits**: Mid-Terms (MTT) and End-Terms (ETT) can be split into separate Theory and Practical components with independent dates, max marks, weightages, examination halls/labs, and seat numbers.
- **Dynamic Attendance Marks Ladder**: Configures institutional attendance incentive marks (e.g., full marks for $\ge 90\%$, decrementing down to the debarment floor).
- **Reverse Target Calculator ("What-If" Exam Predictor)**: Select any desired target grade (e.g. $A+$ or $O$) and let the system calculate the exact marks needed in final exams.
- **CIE Passing Floor Guard**: Real-time internal eligibility monitoring with alert banners before final exams.

### 2. 📅 Live Calendar Sync & WebCal Subscriptions (`webcal://`)
- **Live Subscription Feed**: Subscribe to your real-time schedule via WebCal feed (`webcal://.../api/calendar/feed/:token.ics`). Any timetable change or new exam automatically reflects across **Apple Calendar**, **Google Calendar**, and **Microsoft Outlook**.
- **Private Calendar Tokens**: Secured via private tokens with one-click token regeneration to revoke old calendar links at any time.
- **RFC 5545 iCalendar Exports**: Download standalone `.ics` packages for weekly lectures, upcoming assignments, or university exams with pre-configured 24-hour and 2-hour advance alarms.

### 3. ⚠️ Real-Time Schedule Clash Detection
- **Intelligent Collision Detection**: Automatically flags overlapping lectures and lab periods while respecting lab batch isolation and odd/even week cycle cadences.
- **Visual Warning Badges**: Highlights collisions with amber warning badges across both Daily and Weekly timetable views.
- **Pre-Creation Conflict Guard**: Validates slots during entry to warn students before saving conflicting classes.

### 4. 🧮 Interactive "What-If" Attendance Simulator & Recovery Planner
- **Dedicated Simulation Center**: Open the dedicated simulator from the Attendance Calculator toolbar to test scenarios across individual subjects or your entire semester.
- **Absence Trajectory Modeling**: Drag the absence slider to preview percentage drops, remaining safe bunk margin, and debarment risks.
- **Eligibility Recovery Calculator**: Computes the exact number of consecutive classes you must attend to restore eligibility above your college minimum.

### 5. 📋 4-Stage Task Kanban & Continuous Assessment (CA) Score Sync
- **4-Stage Workflow**: Move academic tasks smoothly across **To Do**, **In Progress**, **Submitted**, and **Graded** stages.
- **Continuous Assessment (CA) Score Linkage**: Record scores (`scoreObtained` / `maxScore`) and assign tasks directly to CA components (e.g. `CA1 Assignment`), automatically feeding internal marks into the Grade Hub.
- **Lecture Quick-Add Shortcut**: Add assignments and lab deliverables directly from today's active or upcoming class cards on the Live Hero dashboard.

### 6. 📝 Examination Hub, Allowed Materials & Printable Hall Pass
- **Allowed Materials Checklist**: Tag required items per exam (e.g. *Scientific Calculator (fx-991EX)*, *Admit Card*, *Student ID*, *Formula Sheet*, *Clear Clipboard*) with one-click preset buttons.
- **Printable Examination Hall Pass**: Generate clean, printable one-page examination entry cards displaying subject codes, examination halls, sessions, seat numbers, and allowed materials.
- **Grade Hub Deep Links**: One-click navigation from any exam card straight into the target score predictor in the Academic Performance Hub.

### 7. 🔐 256-Bit AES-GCM Encrypted Backups & Local Rolling Snapshots
- **Cryptographically Secure Archives (`.asbak`)**: Client-side AES-GCM 256-bit encryption with PBKDF2 key derivation (100,000 iterations) using `window.crypto.subtle`. Export your full profile, schedule, and grade history protected by a custom passphrase.
- **Local Rolling Snapshots & 1-Click Rollback**: Capture local restore points in both native SQLite desktop and web browser modes. Includes automated daily background snapshots and 1-click rollback.

### 8. 🪪 Mode-Specific Identity & 6-Digit PIN Security
- **Offline Desktop Mode**: Authenticates exclusively via case-sensitive **Usernames** (`^[a-zA-Z_][a-zA-Z0-9_\.\^-]{5,24}$`). No email address required.
- **Web Hosted Mode**: Retains standard email-based authentication.
- **6-Digit Quick Switch Security PIN**: Rapid profile switching on shared library/lab computers protected by a 6-digit PIN keypad with auto-unlock.

### 9. 🗓️ Timetable Examination & Seating Room Overlay
- Visual timetable overlay banner directly on the Daily and Weekly schedule grids.
- Displays confirmed examination dates, sessions, halls/labs, and assigned desk/seat numbers alongside regular lecture slots.

### 10. 🔄 Day Order Swaps & Schedule Overrides
- **Institutional Compensation Days**: Easily switch schedules when your college declares a weekend or holiday as a working day following another day's timetable (e.g. *"Running Tuesday's schedule on Saturday"*).
- Configure overrides directly from the **Timetable Grid** using the **"Day Swap"** tool.
- The **Live Lecture Hero** and **Daily Agenda** immediately adapt to the swapped day's classes while preserving the true calendar date.

### 11. ⚪ 3-Way Class Marking & Zero-Penalty Logging
- Mark classes as **Present**, **Missed / Absent**, or **⚪ Not Conducted**.
- **Not Conducted** handles sudden half-days, professor absences, strikes, or holidays—logging the event without reducing your safe bunk count or penalizing your percentage.

### 12. ⚖️ Institutional OD / Excused Attendance Policies
Configure how your university handles On-Duty (OD) / Medical Leave in **Profile Settings**:
- **Exemption Mode** (UGC Standard): Excused classes are omitted from total lectures held, preventing penalties.
- **Full Credit Mode** (SRM / Manipal / Amity): Excused classes count as both held and attended, boosting attendance.
- **Course-Level Attendance Bonus**: Award bonus classes ($+N$ classes) or percentage boosts ($+X\%$) for college fests or sports meets.

### 13. 🎯 Semester Start Date Calibration & Countdown
- Set your official semester start date during registration or in Settings.
- If classes have not yet begun, the dashboard displays a live **`Classes Start in X Days`** countdown.

### 14. 🔗 Direct LMS Submission Shortcuts
- Attach assignment submission portal links (Moodle, Blackboard, Google Classroom, Canvas, or Google Drive) directly to tasks.
- Launch your submission page in 1-click using the **`🔗 Submit on LMS`** button on task cards.

### 15. 🏛️ Multi-Semester History & Academic Vault
- Complete multi-semester transcript preservation—previous semesters are never overwritten.
- Store official marksheet PDF / Google Drive links for verified grade records.
- Track lifetime degree metrics: **Cumulative GPA (CGPA)**, **Total Credits Earned**, and **Average Attendance**.

### 16. 📑 1-Click Timetable PDF Scanner
- Upload your college schedule PDF (such as university ERP exports) to extract courses, faculty names, room numbers, and weekly slots in seconds using client-side `pdfjs-dist`.

---

## 🖥️ Universal Desktop App (Tauri v2)

AcademiaSync is packaged as a high-performance native desktop application powered by [Tauri v2](https://v2.tauri.app):

```bash
# Run the native desktop app in development
npm run desktop:dev

# Build standalone native installers (.dmg on macOS, .exe on Windows, .deb on Linux)
npm run desktop:build
```
- Consumes under 30MB of RAM.
- Powered by a local embedded SQLite database (`data/academiasync.db`).
- Integrated system tray icon and menu bar widget.
- Native desktop notifications before upcoming lectures.

---

## 🔧 Common Troubleshooting (Fresh OS)

### 1. `command not found: node` or `'node' is not recognized`
- **Cause**: Node.js was just installed, but the open terminal has not refreshed its environment variables.
- **Solution**: Completely close and re-open your terminal or command prompt. On Windows, verify that *"Add to PATH"* was selected during Node.js installation.

### 2. Native Compilation Error during `npm install` (`better-sqlite3`)
- **Cause**: Missing C/C++ compiler toolchain required to compile native database bindings.
- **Solutions**:
  - **Windows**: Run `npm install --global windows-build-tools` or install the C++ Desktop workload from Visual Studio Community Installer.
  - **macOS**: Run `xcode-select --install` in Terminal.
  - **Linux**: Run `sudo apt install build-essential python3` (Debian/Ubuntu) or `sudo dnf install gcc gcc-c++ make python3` (Fedora).

### 3. Port `5001` or `5173` Already in Use
- **Cause**: Another service or an earlier instance of AcademiaSync is occupying the port.
- **Solution**:
  - Stop any existing Node processes:
    - **macOS / Linux**: `killall node` or `lsof -ti:5001 | xargs kill -9`
    - **Windows**: `taskkill /F /IM node.exe`

---

## 📡 REST API Quick Reference

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/api/health` | SQLite database connection status & version info |
| `POST` | `/api/auth/register` | Register student profile (username for offline, email for web) |
| `POST` | `/api/auth/login` | Authenticate student via username or email |
| `GET` | `/api/data/:userId` | Retrieve complete student profile, schedule, and vault |
| `POST` | `/api/users/mid-sem-catchup` | Calibrate mid-semester baseline attendance, conducted exams & tasks |
| `POST` | `/api/courses` | Create course with credit hours & baseline calibration |
| `POST` | `/api/slots` | Add weekly timetable slot |
| `POST` | `/api/attendance` | Record class status (`present`, `absent`, `cancelled`) |
| `POST` | `/api/schedule-overrides` | Set day order override (e.g. running Tuesday on Saturday) |
| `DELETE` | `/api/schedule-overrides/:id` | Remove a schedule override |
| `POST` | `/api/exams` | Add exam with allowed materials checklist, seat & room details |
| `POST` | `/api/tasks` | Create task with CA component score sync & LMS submission link |
| `POST` | `/api/calendar/token` | Retrieve or generate private WebCal subscription token |
| `POST` | `/api/calendar/token/regenerate` | Invalidate and reissue calendar token |
| `GET` | `/api/calendar/feed/:token.ics` | Public live WebCal subscription feed (RFC 5545 iCalendar stream) |
| `POST` | `/api/assessment-schemes` | Save course assessment scheme (rules, CA weightage, MTT/ETT splits) |
| `POST` | `/api/assessments` | Record or update assessment score, date, room, and seat |
| `DELETE` | `/api/assessments/:id` | Remove an assessment component |
| `POST` | `/api/attendance-policy` | Configure institutional grading scale & attendance marks ladder |

---

## 🤝 Contributing

1. Fork the repository.
2. Create your feature branch (`git checkout -b feature/AmazingFeature`).
3. Commit your changes (`git commit -m 'feat: Add some AmazingFeature'`).
4. Push to the branch (`git push origin feature/AmazingFeature`).
5. Open a Pull Request.

---

## 📄 License

Distributed under the **MIT License**. See [`LICENSE`](./LICENSE) for details.

<p align="center">
  Crafted for students worldwide.
</p>