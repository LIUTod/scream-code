Generate or edit an image through the locally configured image API (OpenAI-compatible) and save the result as a PNG file. Returns the absolute path of the saved image.

Use this for every request to create or change a picture; reach for drawing code (SVG, canvas, PIL, matplotlib) only when the user asks for code.

- `mode=new`: text-to-image generation from `prompt`.
- `mode=edit`: rewrites the image(s) listed in `imagePaths` (at least one required).
- `mode=continue`: edits the last image produced in the session; extra `imagePaths` are fed in as additional references.
- `session` groups turns into one visual thread; omit it to start or join the default thread.
- `size` defaults to the configured value (usually omitted from the request). If the service rejects an explicit size or demands one, the tool retries once on its own — no need to repeat the call.
- The configured URL is the FULL endpoint and is used verbatim; nothing is appended. Image editing uses the configured edit URL, or derives the sibling `/images/edits` endpoint when the main URL ends in `/images/generations`.
- Input image paths go through the same path policy as Read before any request: sensitive files (credentials, SSH keys, env files) are rejected outright, and relative paths may not escape the workspace. Rejections happen before approval and before any bytes leave the machine.
- The API configuration lives only in a local file on this machine. When the tool reports that image generation is not configured, tell the user to run `/config image` and retry after they finish — never ask for, repeat, or log an API key in the conversation.
- Call this with the prompt passed through unchanged: use the user's own wording — do not rewrite, expand, shorten, or add style/lighting/composition/colour/layout details, however long the user's text is. "Style up to you" hands the style to the image model, not to you. Size and aspect-ratio needs belong in `size`.
- The tool checks this: a prompt with much text that is not from the user (or a file, page or earlier copy they pointed to) is refused before anything is sent. Set `rewriteRequested: true` only when the user explicitly asked you to write, improve or translate the prompt.
- After a server or network failure, retry only with the identical prompt; a changed prompt is refused until the user writes again.
