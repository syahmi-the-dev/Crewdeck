# What's new

Changes you will notice, newest first. Settings → General → What's new shows this file.

## 0.3.2 (27 December 2026)

- **Instructions for new chats** (Settings → General): your own text, given to Claude in every chat you start in Crewdeck. Chats you already have keep the text they started with.
- **File names in the chat open more often.** New chats are told to write the full path of every file. A file named without its folder is also looked for in the whole project, and in folders the chat's commands worked in.

## 0.3.1 (27 December 2026)

- **Sessions that were already open** when you start Crewdeck are on the board at once, with their title, model and tokens. Thanks to afiqiqmal.
- **macOS and Linux: files from a folder you name in a prompt**, such as `/Users/me/assets`, show in the session when a script makes them there. Thanks to basyrun.
- **Show idle sessions** in the Filter works under every tab, and the board says how many sessions a tab or status filter hides, with a button to show them.
- **The Update button** no longer refuses a folder that Windows knows by its short name (`C:\Users\LONGNA~1`).

## 0.3.0 (26 December 2026)

- **Ultracode** in New Chats: a switch in the New chat window and under Effort in the chat, for models that have it. Claude plans the work and runs many agents, which uses far more tokens. Off for every new chat; a chat keeps it until you turn it off. Its crew card has an Ultracode badge while it is on.
- **Default model and effort** for new chats (Settings → General). A chat keeps its own model and effort until you change them, also after Crewdeck was closed.
- **Backup.** A copy of the database every day or every week, at the hour and in the folder you choose (Settings → Data), or at once with Back up now. On from the start: every day at 12:00, the last 3 copies.
- **A smaller database.** The full hook data of an event (session panel → Raw events) is kept for 3 days instead of 30, and the session panel loads less. The first start after this update takes a few seconds longer.
- **A chat you close** always shows as ended. Some stayed on Your turn.
- **Chats started in Crewdeck** are marked Crewdeck instead of Desk.

## 0.2.0 (25 December 2026)

- **Crew themes.** Other 3D characters in place of the robots, for main agents and subagents, or a random mix. The robot button in the top bar lists them: Happy Cat, Mad Goose, Smooth Agent. You can make your own. Versions of a theme stay side by side, with their commit as a badge.
- **Safer Crew themes.** A theme is taken apart, checked and rebuilt before it is shown, and one that freezes the page twice is replaced by the robots.
- **Languages.** English, Bahasa Indonesia, Bahasa Melayu and Simplified Chinese (Settings → General), for the screens, the activity lines, errors and desktop notifications.
- **The crew cards** show how full each chat's context window is, beside its tokens.
- **Your own colours.** Background, accent, buttons, and the fill and border of every status (Settings → Colours).
- **Messages sent while Claude is busy** stay in the chat until Claude has read them, also when you close and reopen it.
- **Open in IDE** works with VS Code and Cursor too.
- **The chat** colours code, lays out JSON, and shows a tip above the message box now and then. New Chats know that the chat can draw diagrams.
- **A warning when your plan limit is nearly used** (90 %, Settings → Alerts), and a colour on the usage button.
- **Fewer notifications.** The browser sends none when Windows already shows one, or while you are looking at Crewdeck.
- **An icon beside the Windows clock** shows how many chats need you, without a sound. Click it to bring Crewdeck to the front (Settings → Alerts turns it off).
- **Remote Control** says when its connection is lost, connects again once by itself, and has a Reconnect button. It stays on after Rewind.
- **Chats that are still running** stay on the board after a day of quiet (Filter → Show idle sessions).
- **Tabs in the code panel** show the full path when you point at them, and have a right-click menu: copy path, close, close others, close to the right, close all.
- **Files in the chat are easier to open.** New Chats write full paths, pictures, videos and PDFs are links too, and a bare name also opens a file outside the chat's folder if Claude wrote files there.
- **Sounds** when a chat needs approval, finishes or fails (off; turn them on in the Crew theme window). A theme can bring its own.
- **History** no longer lists chats where nothing was asked, nor Crewdeck's own checks of your plan usage.
- **Long permission requests** fold, so the buttons stay in view.
- **A notice when the install file must run again**, because the Claude Code hook on your computer is from another version.
- **Settings:** Reset this section, the version number, and this list.
- The Graph view is gone.

## 0.1.0 (24 December 2026)

- First version called Crewdeck: the crew board, Needs you, approvals and replies from the browser, New Chat, the code panel, history and analytics.
- **Update** in the top bar installs a newer version while Crewdeck keeps running.
- One install file for Windows and one for macOS.
