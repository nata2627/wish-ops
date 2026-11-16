# Chat mode

For chats where you cannot run commands or write files. The steps add and find are the same as in SKILL.md: web search, open item pages, show options, wait for the user's choice. Only the output differs.

## Output

When the user is done choosing, answer with:

1. One fenced `json` block with the whole wishlist, valid against [wishlist.schema.json](wishlist.schema.json). Nothing else inside the block, no comments, no trailing commas.
2. Two lines on what to do with it: open the wish-ops render page, paste the JSON, press the button to render. From there the user can print to PDF and copy a link for friends.
3. The report from SKILL.md: prices with store and date, unknown prices, stores not checked.

Do not write HTML, CSS or a poster layout yourself. The render page draws the poster from the JSON, so it looks the same every time.

## Rules for the JSON

- Put the photo link from the item page in `image_url`. Leave out `image_file`: the page cannot read files from the user's computer. If there is no photo link, leave both out; the page shows a plate and lets the user upload a photo.
- Every number in `price`, `price_min`, `price_max` needs `checked_at`. If you could not open the page in this chat, the price is `null`.
- `id`: lowercase letters, digits and hyphens, unique.
- `locale`: `ru` or `en`, by the user's language.
- If the user edits the list later, send the whole JSON again, not a fragment.

## If the chat cannot browse

Say so at the start. Then ask the user for links to the items they want and the prices they see, record these prices with `price_source: "manual"` and today's date as `checked_at`, and say on the report line that prices came from the user.
