MBS WINDOWS DESKTOP PACKAGE
===========================

Target: Windows 10 and Windows 11 (64-bit)

WHAT THIS PACKAGE DOES
- Wraps the existing MBS web app in a Windows desktop window.
- Keeps the existing index.html interface and application features unchanged.
- Uses SQLite for persistent local data.
- Stores the database and automatic backups in the current Windows user's AppData folder, not inside the installation folder.
- Creates Start Menu and Desktop shortcuts in the installer.
- Uninstalling MBS does not delete the user's database or backups.
- Does not require the user to install Node.js separately.

BUILD THE INSTALLER
The actual Windows Setup.exe must be built on a Windows runner. This source package includes
.github/workflows/windows-installer.yml for that build. Upload this project to a GitHub repository,
open Actions, choose "Build MBS Windows Installer", and run the workflow. Download the
MBS-Windows-Setup artifact; it contains MBS-Setup-1.0.0-x64.exe.

For a local build on Windows with Node.js 22 installed:
  npm install
  npm run dist:win

The generated installer is in the release folder.

DATA LOCATION
%APPDATA%\MBS\data\mbs.db
Automatic database backups: %APPDATA%\MBS\data\backups\

IMPORTANT
Keep the MBS database and backups safe. The installer intentionally preserves user data when
uninstalled. The original application UI source is retained as-is.
