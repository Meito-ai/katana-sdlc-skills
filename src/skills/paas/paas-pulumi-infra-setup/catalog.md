# Retrieving what the card leaves out

Read after question 1 of the interview, before question 5, and in step 5 of `SKILL.md`: whenever a value
the card does not hold is needed.

A card holds only what rarely changes. Retrieve the rest during the run:

| What | Where | When |
|---|---|---|
| The npm package, and the credential variables for the card's credential method | the package's Registry page, `https://www.pulumi.com/registry/packages/<registry package>/installation-configuration/`, or the MCP registry tools; Hostinger: its card | after question 1 |
| Regions, server types, prices, images | the card's live catalog (below) | before question 5 |
| Resource types, their arguments and outputs | the installed type definitions, or the MCP registry tools | step 5 |
| Product behaviour, limits and defaults | the vendor's documentation | when the card says **verify**, or a quirk is in doubt |

The card names products by the vendor's names, and states each quirk as it was when written. When
the vendor's documentation or the installed package now says otherwise, they win: follow them, and
tell the user. A source the card names that has moved or no longer answers is the vendor's to
replace: find its successor on the vendor's site.

**The live catalog.** Use the first source that answers:

1. **Authenticated**, when the provider's credentials are set in this session's environment (test
   with `node -p "Boolean(process.env.NAME)"`) or its CLI is logged in. It shows what this account can actually buy in each
   region. Read-only calls only, and pass credentials by variable name, never by value.
2. **Public**: the card's public API or pages. A page too long for the fetch tool can be fetched
   with `curl` and parsed; a page that renders with JavaScript holds no data. A third-party catalog
   may fill a gap, named as the source.
3. **Neither answers** a value: say so, and ask the user to run the card's authenticated calls and
   paste the output (it holds no secret), or to read the value from the provider's console. A value
   no source confirms is asked for, never guessed.

Take from it the regions, then for the chosen region: each server type's vCPUs, memory, disk,
architecture, monthly price and deprecation; and the identifier of the newest Ubuntu LTS image for
x86, in the form the card's `image` row gives. Add to each price any per-server extra the price list
names (a public IPv4 billed separately, for example). Mark a price that is derived or third-party
as an estimate. Note the source and today's date for step 3.
