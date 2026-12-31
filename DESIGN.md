# Family Budget design standard

Family Budget is an iPhone PWA with three focused views: Budget, Activity, and Funds. A household member should understand the selected month in about 30 seconds and reach transactions or sinking funds in one tap, without scrolling through the whole month.

## 30-second month read

On the Budget view, in this order:

1. **Which month** is selected.
2. **Planned, spent, and remaining** for the month, with a toggle for All, Planned, Spent, or Remaining.
3. **Available to spend** and **Left to assign**, visible without opening a sheet.
4. **Category status** — each category uses the same toggle and turns green, yellow, or red from spent ÷ planned.
5. **Income and balance** — inside Income & left to assign: budgeted amount, received amount, left to assign, Balance month, Available to spend, and the informational sinking funds planned total.
6. **What to do next** — balance the month, review excluded rows, edit a planned amount, log, sync, or open Activity or Funds.

Activity holds recent transactions, category filters, and excluded or needs-review rows. Funds holds sinking funds and the entry to Savings accounts. The bottom tab bar switches those views. Sync CSV and Log stay reachable from every view.

If a number needs a sentence to be trusted, put that sentence next to the number.

## Plain-language calculations

Use these labels and meanings everywhere:

| Label | Meaning |
| --- | --- |
| Received income | Non-excluded income transactions in the selected month. |
| Budgeted income | The amount this month is allowed to assign. Defaults to received income. A custom amount stays until someone switches back to received income. |
| Assigned to spend | Sum of this month's spending-category targets. |
| Assigned to savings | Extra savings for this month, plus money moved into sinking funds from this month. It is not spendable cash. |
| Left to assign | Budgeted income minus spending assignments minus savings. |
| Planned | Sum of this month's spending-category targets. Savings is shown separately. |
| Spent | Money already spent this month, including refunds as reductions. Spending that is not in a listed category stays in the month total. |
| Remaining | Planned minus spent. A negative amount is shown as over. |
| Available to spend | Budgeted income minus savings set aside minus money already spent. Category leftovers are not subtracted again. Sinking fund deposits from this month count as savings set aside. |
| Sinking funds planned | Sum of each sinking fund's monthly target. Informational only. It does not reduce Available to spend or Left to assign, and it is not added to Planned spending or Planned savings. Only actual sinking fund deposits affect the budget. |
| Left to spend | Do not use this as the main figure. Category rows still show each category's remaining amount. |

Rules:

- Changing one month never changes another month.
- Newly imported or restored income updates budgeted income only while the month is using received income.
- A custom budgeted amount is not overwritten by sync, import, or restore.
- If received income differs from a custom amount, show a clear notice and a way to use received income.
- If assignments exceed budgeted income, warn in words, not color alone.
- When left to assign is $0, say the month is balanced.

## Balancing a month

Balancing must be obvious:

- Show **Left to assign** or **Month balanced** on the income card.
- Tell the user to tap a category target or Savings to assign this month only.
- Category edits opened while balancing default to **This month only**.
- Keep **All future months** available for the existing default-target workflow.

## Layout and type

- One column, max width 480px, 16px page padding.
- Background `#fafaf9`, cards white, 18px card radius, 1px `#e7e5e4` borders.
- Font: system UI (`-apple-system`, SF Pro, Segoe UI). Body 16px. Hero amount 44px / 800. Section titles 16px / 700. Hints and meta 13px.
- Use tabular numbers for money.
- Keep 8px rhythm: 8 / 12 / 16 / 24.
- Keep routine budget work on Budget, Activity, and Funds. Sheets are for edits. Do not add extra screens beyond those three views and the existing Savings accounts and Review moves screens.

## Tap targets and safe areas

- Interactive controls are at least 44×44px.
- Top bar respects `safe-area-inset-top`. The action bar, tab bar, and sheets respect `safe-area-inset-bottom`.
- Primary actions stay reachable above the home indicator.
- Do not rely on hover.

## Accessibility

- Visible `:focus-visible` outline.
- Icon-only buttons have `aria-label`.
- Status is never color-only: pair color with text such as Over budget, Month balanced, or $40 left to assign.
- Notices use `role="status"` or `role="alert"`.
- Contrast: body text `#1c1917` on `#fafaf9` / white; secondary text no lighter than `#57534e` for essential labels.
- Honor `prefers-reduced-motion`.

## Empty, loading, error, saved

| State | Required treatment |
| --- | --- |
| Loading | Keep the month label, show “Loading [Month]…” and disable duplicate refreshes. |
| Empty transactions | Explain Sync CSV or + Log. |
| Empty income | Say no income received yet, and offer Log income or Edit budgeted income. |
| Error | Keep the last good month on screen when possible, and show a plain error with Retry. |
| Saved | Toast that names what changed and the month, e.g. “Saved December income ($4,200)”. |
| Offline / failed save | Leave the sheet open, keep the typed amount, and show the error on the sheet. |

## Income feature checklist

- Budgeted income and received income are both visible.
- Edit is a 44px control labeled Edit income.
- Custom vs received is stated in words.
- Mismatch notice is visible without opening a sheet.
- Left to assign / over-assigned / balanced is visible.
- Savings assignment is visible and labeled as not part of Available to spend.
- Sinking funds planned is visible as the sum of monthly targets, labeled as informational and not deducted.
- A sinking fund deposit names the month the money comes from and shows Available to spend before and after.
- Savings accounts show the synced balance, last-updated time, minimum kept aside, amount available for sinking funds, each fund allocation, and unassigned money. Missing balances say they are unavailable.
- Fold Reserve is labeled Manual, shows its last-updated time, and has a 44px control to edit the balance and minimum. Bank-synced balances stay read-only.
- Assigning money already in savings does not change this month's Available to spend. A linked monthly deposit shows the pending transfer and Available to spend before and after.
- Creating a sinking fund with an opening balance offers Already in savings. When that is on, the opening balance counts as pre-existing savings and does not reduce this month or create a pending transfer.
- Deleting a sinking fund returns only this month's deposits to Available to spend. Earlier saved money stays out of this month, and the confirmation says so.
- A savings account below its minimum shows a warning even when $0 is assigned to funds.
- A Fold Reserve deposit stays pending until Transferred. The confirmation can add the deposit to the recorded Fold Reserve balance in the same tap, and leaves the box off when no balance is set yet.
- Month switch updates every income figure.
- Budget, Activity, and Funds are each one tap from the bottom tab bar. Tapping a category opens Activity filtered to that category.

## Review before implementation

For any user-facing change, write the intended 30-second read, labels, and states first. Then implement, then compare iPhone screenshots against this standard.
