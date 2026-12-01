# Madina's Nail Empire

Bilingual static portfolio and consultation website for professional salon-team education in Riyadh. Based on the supplied Madina salon portfolio (pages 1–11). No server-side customer database, payment handling, analytics or third-party scripts.

## Preview

Run `python -m http.server 8000` from the repository and visit `http://localhost:8000`.

## Deployment

Use GitHub Pages (Settings → Pages → Deploy from a branch → main / root) or an HTTPS static host. `_headers` is included for compatible hosting providers; GitHub Pages does not apply arbitrary custom response headers. The HTML meta CSP supplies a subset of the same protections. Configure headers on the final host and verify HTTPS. The inquiry form prepares a WhatsApp message; the visitor must review and send it. No personal data is stored by the site. Confirm portfolio claims, image publication permission, Arabic copy and business contact details before launch. Images are extracted from the provided portfolio, not stock photos. No fabricated prices, reviews or booking availability.

## References

- [The GelBottle Academy](https://academy.thegelbottle.com/) — education-focused content architecture inspiration.
- [W3C accessibility](https://www.w3.org/WAI/tips/designing/)
- [OWASP CSP guidance](https://cheatsheetseries.owasp.org/cheatsheets/Content_Security_Policy_Cheat_Sheet.html)
