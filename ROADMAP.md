# Roadmap

What is not in the first version, in the order I plan to take it up. Each line says why it waits.

## Next

1. **Picking items on a page in the full version.** Today the agent shows options as tables in the terminal. A short local page with photos and buttons is easier to choose from; it would be deleted once the poster is built.
2. **Delivery region.** Wildberries and Ozon prices and delivery depend on the region the store guesses from the IP address. A region setting would make prices match what friends see.
3. **Ozon item data as JSON.** Wildberries prices already come from the card data the page loads itself; Ozon still comes from the page markup, which is slower and has no per-variant prices.
4. **One browser for a whole search.** Chrome starts for every page that needs it (about 5 s each). Keeping one window open for the whole run would make long lists faster.
5. **AliExpress.** Item links from its search open only after a click in the results; not handled yet.
6. **Price watch.** Re-check the prices on a saved wishlist and show what changed. Needs a schedule and somewhere to keep the history.

## Later

- **Reserving gifts.** Friends mark an item as taken so two people do not buy the same thing. Needs shared state, which a static page with data in the link cannot hold.
- **A wishlist for someone else** and **Secret Santa.** Different flows (gift budget, hiding the list from its owner, drawing pairs) on top of the same poster.
- **More themes.** The poster has one theme; a theme is a folder in `themes/`, so a new one is added without touching the renderer.
- **Story image and QR code.** A tall PNG for stories and a QR code that opens the share link.
- **MCP adapters** for stores, so other agents can call the search directly.
- **A chat bot** that builds the poster from messages.
- **Hosting the render page** outside GitHub Pages, with its own domain.

## Not planned

- **Getting around site protection.** No captcha solvers and no browser fingerprint changes. A store that asks for a captcha opens in a visible Chrome window and a person solves it; a store closed for a country is reported as not checked.
- **Affiliate links.** Links on the poster go to the item page as found, without tracking parameters.
