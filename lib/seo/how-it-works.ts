/**
 * The four steps, used by the landing page, /how-it-works, its HowTo JSON-LD
 * and /llms.txt so the visible copy and the markup can never drift apart.
 */
export const HOW_IT_WORKS = [
  {
    id: "set-up",
    title: "Set up your business",
    short: "Add your shops, staff, GST details and stock.",
    body: "Start with your shop name and GST details. Add each branch, give every staff member their own access, and bring in the stock and customers you already have.",
    points: ["Import customers, stock and old invoices from CSV", "Set GST rates and HSN codes for each category", "Choose what each person can open"],
  },
  {
    id: "run",
    title: "Run the daily counter",
    short: "Bill, test eyes, track orders and receive purchases.",
    body: "Staff make the bill, save the prescription and take the payment on one screen. The order moves from the lab to pickup, and stock updates as they go.",
    points: ["GST bills by print, PDF or WhatsApp", "Prescriptions saved with every customer", "Billing carries on without internet"],
  },
  {
    id: "understand",
    title: "Eva reads the business",
    short: "Your records become a briefing and straight answers.",
    body: "Everything the counter records feeds Eva. It adds up the day, notices what is off, and answers questions about any shop from the same live data.",
    points: ["A daily briefing with sales, dues and late orders", "Alerts when fast sellers run low or sales drop", "Changes to stock, prices and payments wait for your approval"],
  },
  {
    id: "grow",
    title: "Grow with the right promotion",
    short: "Reach the customers who have a reason to return.",
    body: "The AI Growth Copilot picks out customers who are due an eye test, holding store credit or slowly drifting away, and writes a WhatsApp message for each group.",
    points: ["Six customer groups built from your own records", "You choose who gets it and edit the words", "Customers messaged in the last 14 days are left out"],
  },
] as const;
