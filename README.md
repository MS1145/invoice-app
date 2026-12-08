# Invoice Maker

A small web app for making **proforma invoices** and **purchase orders**: fill in the details and items, then print or save an A4 PDF.
It is plain HTML, CSS and JavaScript, with no build step and no server, so it can be hosted free on GitHub Pages.

## Features

- **Purchase orders** in the style of the sample PO: your letterhead at the top, then Supplier / vendor, Buyer / ship to, the item table, amount in words, terms & conditions, the supplier's bank details (for L/C), numbered notes and your stamp.
  - **Create purchase order** on any invoice copies its items into a new PO.
  - Typing a supplier you have ordered from before fills in their address and bank details.
  - PO numbers such as `IT-PO-20261208-001`: `{DATE}` in the prefix becomes the PO date, and numbering restarts each day.
- Letterhead (logo, address, phones, email, GST number) printed on both documents; set it in **Settings → Company letterhead**.
- An invoice layout based on the Excel proforma: company header, buyer, shipping details, item table (Make, Model, CC, YOM, Chassis No, Engine No, HS Code, Qty, Unit Price, Amount), terms, bank details, and the signature/stamp.
- **Paste from Excel**: copy rows in Excel and paste them into any cell of the items grid.
- Automatic numbering (e.g. IC04 → IC05), with a warning if a number is already used.
- Changes save automatically. Invoices can be duplicated, searched and deleted.
- Saved buyers: type a buyer you have invoiced before and the address fills in.
- Default terms for new invoices. `{MONTH}` becomes the invoice month, e.g. `DEC 2026`.
- Print / Save as PDF on A4. A 20-row invoice fits on one page.
- Upload a photo of your stamp; the app can remove the paper background.
- Export and import a backup file.

## Where your data is kept

Everything is stored in the browser you use (localStorage). Nothing is uploaded, so the public website contains no company, bank or customer data.

- Each browser and computer has its own copy. To move your data, use **Settings → Export backup**, then **Import backup** on the other one.
- Clearing your browser's site data deletes the invoices, so export a backup regularly.
- **Never commit a backup file to this repository.** It contains your bank details and signature. `.gitignore` already excludes `*backup*.json`.

## Put it on GitHub Pages

1. Create a new repository on GitHub, e.g. `invoices`.
2. Upload the contents of this folder (`index.html`, `css/`, `js/`, `README.md`, `.gitignore`, `.nojekyll`) to the repository root.
   - Website: **Add file → Upload files**, drag them in, then **Commit changes**.
   - Command line, from this folder:
     ```
     git init
     git add .
     git commit -m "Invoice maker"
     git branch -M main
     git remote add origin https://github.com/<your-user>/invoices.git
     git push -u origin main
     ```
3. In the repository, open **Settings → Pages**. Under *Build and deployment*, choose **Deploy from a branch**, branch **main**, folder **/ (root)**, then **Save**.
4. After a minute the site is live at `https://<your-user>.github.io/invoices/`.
5. Open the site, go to **Settings → Import backup**, and choose your backup file. You can also fill in Settings by hand.

To update the site later, upload the changed files again; GitHub Pages redeploys automatically.

## Printing tips

In the print dialog choose **Save as PDF** (or your printer), paper **A4**, margins **Default**, and turn **Headers and footers** off.
The suggested file name is the invoice number and buyer, e.g. `Proforma Invoice - IC05 - J L RACING.pdf`.

## Run it locally

Double-click `index.html`, or serve the folder with any static server, for example `python -m http.server`.

## Files

```
index.html          page structure
css/app.css         app interface
css/invoice.css     the A4 invoice and print rules
js/util.js          formatting, parsing and totals
js/invoice-doc.js   builds the printable invoice
js/app.js           storage, screens and editing
```
