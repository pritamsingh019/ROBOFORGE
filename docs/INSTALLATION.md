# Installation

You need [Node.js](https://nodejs.org) 22.12 or newer and a current browser with WebGL 2. No other software, account
or key is required.

## Windows

1. Install Node.js from its website and open **PowerShell**.
2. Get the code: `git clone https://github.com/pritamsingh019/ROBOFORGE.git`, or download the ZIP from GitHub and extract it.
3. Run:

```powershell
cd ROBOFORGE
npm install
npm run dev
```

4. Open the address it prints, normally <http://localhost:5173>.

If PowerShell refuses to run `npm` because scripts are disabled, use **Command Prompt**, or type `npm.cmd` instead of `npm`.

## macOS and Linux

The same three commands work in any terminal.

## Production build

```sh
npm run build
npm run preview
```

`dist/` contains only static files with relative paths, so any static web server can host it, including in a
subfolder. Opening `dist/index.html` by double-clicking does not work, because browsers block modules on `file://`.

## Without internet

Only `npm install` needs the network. After that the development server, the build and the application all work
offline.

## Your data

Work is stored in the browser's local storage for the address you opened. Another browser, another port or clearing
site data shows an empty workspace. Use **Projects → Export project** to back up or move your work.
