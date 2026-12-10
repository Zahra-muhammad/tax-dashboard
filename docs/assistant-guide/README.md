# The assistant's guide

The assistant answers “how do I…” questions from the files in this folder. Please edit them freely: plain words, short steps.

How a file works:

- `# Title` is the name of the page.
- `Page:` lists the addresses it explains. `/tasks/*` means every page under /tasks. “Help with this page” uses this line.
- Every `##` heading is one answer. Write the heading the way people ask: “How to add a client”.
- Write button names exactly as they are on the screen.
- Don't write tax numbers, deadlines or penalties here. The assistant reads those from Settings → Tax rules, so they are never out of date.

After you change a file, run `npm run assistant:index`.

The index also holds the tax rules and the services, so run it after those change too. Until it has run once, the app reads these files directly.

To see what people asked that the guide couldn't answer: Settings → Assistant log → “Didn't know” and “Didn't understand”.
