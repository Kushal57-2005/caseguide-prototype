# CaseGuide Frontend (`client/`)

The CaseGuide frontend is a React 19 + Vite single-page application offering an editorial, Claude-inspired legal research interface for Indian users.

> [!IMPORTANT]
> **Current Legal Focus:** The interface and knowledge experience currently focus **exclusively on Indian Traffic Laws and Motor Vehicle Acts** (Motor Vehicles Act, 1988 and amendments, traffic penalties, driving licences, vehicle registration/transfer, and Motor Accident Claims Tribunal [MACT] claims). In `ChatComposer` and `SettingsModal`, the legal domain is intentionally locked to **`Motor Vehicle Law`** and research depth to **`Detailed Research`**, with additional areas of Indian law planned for future releases.

For full-stack setup and backend details, see the [Main README](../README.md) and [Backend Documentation](../server/README.md).

---

## Tech Stack

- **Framework:** React 19 (`react`, `react-dom`)
- **Build Tool:** Vite 8 (`vite`, `@vitejs/plugin-react`)
- **Markdown Rendering:** `react-markdown` + `remark-gfm` (for structured summaries, analysis lists, and fallback prose)
- **Icons:** `lucide-react`
- **Typography:** Inter, Plus Jakarta Sans, and Playfair Display (loaded via Google Fonts in `index.html`)
- **Linting:** `oxlint` (configured via `.oxlintrc.json`)
- **Styling:** Custom CSS (`src/index.css`, `src/App.css`) with Light, Dark, and System theme tokens via `data-theme`

---

## Directory Structure

```text
client/
├── public/
│   ├── favicon.svg
│   ├── icons.svg
│   └── logo.jpg
├── src/
│   ├── assets/              # Static images (logo.jpg, hero.png, react.svg, vite.svg)
│   ├── components/
│   │   ├── AuthModal.jsx        # Sign-in & registration modal with quick demo fill
│   │   ├── ChatComposer.jsx     # Multiline composer, char counter, locked domain/mode pills
│   │   ├── ChatView.jsx         # Main viewport, editable chat header, message stream, retry UI
│   │   ├── ConfirmModal.jsx     # Theme-aware confirmation dialog for deleting chats
│   │   ├── LegalAnswerCard.jsx  # Structured legal response card (citations, precedents, steps)
│   │   ├── SettingsModal.jsx    # Theme selector, locked research defaults, account sign-out
│   │   ├── Sidebar.jsx          # Collapsible sidebar with search, rename, delete, theme toggle
│   │   └── WelcomeScreen.jsx    # Empty-state screen with 4 Motor Vehicle Law sample prompts
│   ├── context/
│   │   ├── AuthContext.jsx      # JWT session management (login, register, logout, getMe)
│   │   └── ThemeContext.jsx     # Light / Dark / System theme state & OS listener
│   ├── services/
│   │   └── api.js               # Fetch wrapper for backend REST endpoints
│   ├── App.css
│   ├── App.jsx                  # Application shell coordinating auth, chats, and modals
│   ├── index.css
│   └── main.jsx                 # React root mount
├── .env.example
├── .oxlintrc.json
├── index.html
├── package.json
├── vite.config.js
└── README.md
```

---

## Key Features & Components

### Authentication (`AuthContext.jsx`, `AuthModal.jsx`)
- Persists JWT tokens in `localStorage` under `caseguide_token` and validates active sessions via `GET /api/auth/me` on mount.
- Handles Google OAuth callback redirects (`#token=...` / `#auth_error=...`), saves the issued JWT, and clears the URL hash cleanly.
- Unauthenticated users are presented with `AuthModal`, supporting **Continue with Google**, **Sign In**, **Create Account** with **6-digit Mailjet Email OTP verification** (auto-focusing 6-box input, full paste support, 60-second resend countdown, change-email option), and a **Fill Quick Demo Credentials** helper (`citizen@caseguide.in` / `demo123`).
- Displays the user's Google profile avatar in `Sidebar` and `SettingsModal` when available.

### Conversation Workspace (`App.jsx`, `Sidebar.jsx`, `ChatView.jsx`)
- **Sidebar:** Create new chats, filter recent research by title, rename or delete conversations via a contextual dropdown, toggle theme, and open settings.
- **Chat Header:** Displays the active chat title with inline editing (`Enter` to save, `Escape` to cancel).
- **Optimistic Messaging & Deduplication:** Immediately renders the user's message on send, rolls back cleanly on API error with a **Retry** button, and skips redundant fetches while creating a brand-new chat.

### Traffic & Motor Vehicle Law Experience (`WelcomeScreen.jsx`, `ChatComposer.jsx`)
- **`WelcomeScreen.jsx`:** Displays 4 quick-start cards tailored to Motor Vehicle Law:
  1. *Driving Without Licence or Insurance*
  2. *Vehicle Registration & Transfer*
  3. *Road Accident Compensation (MACT)*
  4. *Expired Driving Licence Renewal*
- **`ChatComposer.jsx`:** Auto-resizing textarea (`Enter` to submit, `Shift+Enter` for newline), 1000-character limit with remaining-character indicator above 700 characters, locked `Motor Vehicle Law` domain & `Detailed Research` pills, and a scope disclaimer.

### Structured Legal Output (`LegalAnswerCard.jsx`)
Renders both full `StructuredRAGResponse` payloads and fallback prose responses:
- **Topic Header:** Category badge and problem title.
- **Executive Summary & Legal Analysis:** Markdown-formatted plain-language explanation and analysis bullet points.
- **Sources & Statutory Provisions:** Collapsible list of cited Acts/Sections with expandable verbatim statutory excerpts.
- **Relevant Court Precedents:** Judgment cards showing court name, case number, date, excerpt, and an external Indian Kanoon search/record link.
- **What To Do Next:** Numbered step-by-step action plan.
- **Important Warnings & Limitations:** Highlighted callout for legal cautions and scope limitations.
- **Response Actions Bar:** Copy formatted plain text, Retry/Regenerate (on latest response), Web Share (with clipboard fallback), Print/PDF export, and Thumbs Up/Down feedback toggles.

### Theming & Settings (`ThemeContext.jsx`, `SettingsModal.jsx`)
- Supports `light`, `dark`, and `system` modes persisted in `localStorage` (`caseguide_theme`), automatically reacting to `prefers-color-scheme` changes when set to `system`.
- `SettingsModal` exposes theme switching, displays the locked `Motor Vehicle Law` domain and `Detailed Research` depth, and provides account info with **Sign Out**.

---

## Backend API Integration (`src/services/api.js`)

All requests target `VITE_API_URL` (default `http://localhost:5000/api`) and automatically attach `Authorization: Bearer <token>` when present:

- `api.auth.register(payload)` -> `POST /auth/register`
- `api.auth.login(payload)` -> `POST /auth/login`
- `api.auth.getMe()` -> `GET /auth/me`
- `api.auth.sendOtp(payload)` -> `POST /auth/send-otp`
- `api.auth.verifyOtp(payload)` -> `POST /auth/verify-otp`
- `api.auth.resendOtp(payload)` -> `POST /auth/resend-otp`
- `api.auth.googleStatus()` -> `GET /auth/google/status`
- `api.auth.googleTokenLogin(credential)` -> `POST /auth/google`
- `api.auth.getGoogleAuthUrl()` -> `${API_BASE}/auth/google`
- `api.chats.list()` -> `GET /chats`
- `api.chats.create(title)` -> `POST /chats`
- `api.chats.rename(id, title)` -> `PATCH /chats/:id`
- `api.chats.delete(id)` -> `DELETE /chats/:id`
- `api.chats.getMessages(id)` -> `GET /chats/:id/messages`
- `api.chats.ask(id, question)` -> `POST /chats/:id/ask`
- `api.health.check()` -> `GET /health`

---

## Environment Variables & Local Storage

### `.env` Configuration

Copy `client/.env.example` to `client/.env`:

```env
VITE_API_URL=http://localhost:5000/api
```

### `localStorage` Keys Used

| Key | Purpose |
| --- | --- |
| `caseguide_token` | Persisted JWT authentication token |
| `caseguide_theme` | Theme preference (`light`, `dark`, or `system`) |
| `caseguide_domain` | Stored research domain (defaults/normalizes to `Motor Vehicle Law`) |

---

## Scripts

Run from `client/` (or via root workspace scripts):

```bash
npm install          # Install frontend dependencies
npm run dev          # Start Vite development server (http://localhost:5173)
npm run build        # Create production bundle in dist/
npm run preview      # Preview production build locally
npm run lint         # Run Oxlint static checks
```
