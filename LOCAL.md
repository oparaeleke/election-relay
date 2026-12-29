# Election Relay control website

One folder. It contains the website and the Android files the site imports. Node packages are installed on your machine.

Requires Node.js 22 or newer.

```powershell
npm install
$env:VITE_AUTH_ENABLED = "false"
npm run dev
```

Open http://127.0.0.1:8080

`VITE_AUTH_ENABLED=false` is what opens the desk on your computer. Without it you only get the signed-out page, because Google and X sign-in go through the Grok broker, which is not on your machine. With it, you are the local account, and Account, Broadcast, Receive, Archive, and Control all load. The database is a local Postgres file. Do not set `DATABASE_URL`.

On macOS or Linux:

```bash
VITE_AUTH_ENABLED=false npm run dev
```

Paystack top-up still needs a secret:

```powershell
$env:PAYSTACK_SECRET_KEY = "sk_test_..."
$env:VITE_AUTH_ENABLED = "false"
npm run dev
```
