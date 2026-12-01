# Madina's Nail Empire

Bilingual, static website for professional salon-team education in Riyadh. Based on the supplied Madina salon portfolio. No server-side customer database, payment handling, analytics or third-party scripts.

## Preview

Run `python -m http.server 8000` from the repository and visit `http://localhost:8000`.

## Deployment

Use GitHub Pages (Settings → Pages → Deploy from a branch → main / root) or any HTTPS static host. Configure security response headers on a host that supports them. The inquiry form prepares a WhatsApp message; the visitor must send it themselves. Confirm portfolio claims, image permission and business contact details before publication.

## References

- [The GelBottle Academy](https://academy.thegelbottle.com/) — education-focused content architecture inspiration.
- [W3C accessibility](https://www.w3.org/WAI/tips/designing/)
- [OWASP CSP guidance](https://cheatsheetseries.owasp.org/cheatsheets/Content_Security_Policy_Cheat_Sheet.html)
