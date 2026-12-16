# OnCampusFood

**OnCampusFood** is a campus food, snacks, and marketplace delivery web application designed for hostel students to order daily essentials and meals with fast floor delivery.

- **Website:** [https://oncampusfood.me](https://oncampusfood.me)
- **Repository:** [https://github.com/sonu-yv-08/oncampusfood](https://github.com/sonu-yv-08/oncampusfood)

---

## Key Features

- **Storefront & Discovery:** Browse snacks, biscuits, meals, beverages, and marketplace items by college with category filters and search.
- **Order Tray & Payments:** Manage cart quantities, enter hostel delivery details, and pay via UPI QR (with UTR reference) or Cash on Delivery.
- **Order Tracking & Chat:** Follow live order updates, use the cancellation window when eligible, and chat with the seller.
- **Seller & Admin Workflows:** Sellers can list items and manage orders/stock; admins oversee approvals, users, and platform activity.

---

## Data & Security Practices

- **Environment-Based Secrets:** Sensitive keys, tokens, and service credentials are stored in environment variables and never hardcoded in source files.
- **Ignored Local Files:** Local environment files (`.env`) and dependency folders are excluded via `.gitignore`.
- **Role & Session Controls:** Protected actions verify authenticated sessions and user roles before processing requests.
- **Origin & Transport Security:** Allowed origins are restricted to approved domains, and traffic runs over HTTPS.

---

## Tech Stack

- **Frontend:** HTML, CSS, JavaScript
- **Backend:** Node.js, Express
- **Services & Hosting:** Appwrite, Render, Custom Domain (`oncampusfood.me`)