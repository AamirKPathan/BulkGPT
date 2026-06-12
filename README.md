# BulkGPT

Extension scaffold to select and delete multiple chats at once.

Install (developer mode):

1. Open `chrome://extensions` in Chrome.
2. Enable *Developer mode*.
3. Click *Load unpacked* and select this folder.

Usage:

- Open the chat site you want to operate on.
- Use the floating toolbar (bottom-right) to enter Select mode, click chat items to mark them, and press *Delete Selected*.
- If the extension doesn't detect items correctly, edit `content-script.js` and adjust `CHAT_ITEM_SELECTOR` to match the chat list elements on the page.