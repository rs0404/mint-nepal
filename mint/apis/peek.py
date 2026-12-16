"""Read-only "peek" data for the drawer in Mint's bank reconciliation page.

Every call here only reads. Each one checks that the user can read the
document (or party) asked for before returning anything about it.
"""

import frappe
from frappe import _
from frappe.utils import flt, getdate

PEEK_DOCTYPES = ("Bank Transaction", "Payment Entry", "Journal Entry", "Sales Invoice", "Purchase Invoice")
INVOICE_DOCTYPES = ("Sales Invoice", "Purchase Invoice")
PARTY_DOCTYPES = {
	"Customer": ("customer_name", "Sales Invoice", "customer"),
	"Supplier": ("supplier_name", "Purchase Invoice", "supplier"),
}
MAX_ITEMS = 50
MAX_OPEN_INVOICES = 20


def _can_read(doctype: str, name: str) -> bool:
	return bool(frappe.has_permission(doctype, "read", name))


def _files(doctype: str, names: list[str]) -> list[dict]:
	if not names:
		return []
	return frappe.get_all(
		"File",
		filters={"attached_to_doctype": doctype, "attached_to_name": ["in", names], "is_folder": 0},
		fields=["name", "file_name", "file_url", "is_private", "file_size", "attached_to_doctype", "attached_to_name"],
		order_by="creation asc",
	)


def _gl_entries(voucher_type: str, voucher_no: str) -> list[dict]:
	return frappe.get_all(
		"GL Entry",
		filters={"voucher_type": voucher_type, "voucher_no": voucher_no, "is_cancelled": 0},
		fields=[
			"account",
			"debit",
			"credit",
			"party_type",
			"party",
			"against_voucher_type",
			"against_voucher",
			"cost_center",
		],
		order_by="debit desc, credit desc",
	)


def _payments_for_invoice(doctype: str, name: str) -> list[dict]:
	"""Submitted payment entries and journal entries that settle this invoice."""
	payments = []
	pe_refs = frappe.get_all(
		"Payment Entry Reference",
		filters={"reference_doctype": doctype, "reference_name": name, "parenttype": "Payment Entry", "docstatus": 1},
		fields=["parent", "allocated_amount"],
	)
	pe_names = list({r.parent for r in pe_refs})
	pe_info = {
		p.name: p
		for p in frappe.get_all(
			"Payment Entry",
			filters={"name": ["in", pe_names]},
			fields=["name", "posting_date", "mode_of_payment", "payment_type"],
		)
	} if pe_names else {}
	for r in pe_refs:
		info = pe_info.get(r.parent)
		if info:
			payments.append({
				"doctype": "Payment Entry",
				"name": r.parent,
				"allocated_amount": r.allocated_amount,
				"posting_date": info.posting_date,
				"mode_of_payment": info.mode_of_payment,
			})

	je_refs = frappe.get_all(
		"Journal Entry Account",
		filters={"reference_type": doctype, "reference_name": name, "parenttype": "Journal Entry", "docstatus": 1},
		fields=["parent", "debit", "credit"],
	)
	je_names = list({r.parent for r in je_refs})
	je_dates = {
		j.name: j.posting_date
		for j in frappe.get_all("Journal Entry", filters={"name": ["in", je_names]}, fields=["name", "posting_date"])
	} if je_names else {}
	for r in je_refs:
		payments.append({
			"doctype": "Journal Entry",
			"name": r.parent,
			"allocated_amount": abs(flt(r.debit) - flt(r.credit)),
			"posting_date": je_dates.get(r.parent),
			"mode_of_payment": None,
		})

	payments.sort(key=lambda p: getdate(p["posting_date"]) if p.get("posting_date") else getdate("1900-01-01"))
	return payments


def _invoice(doctype: str, name: str, with_payments: bool = True) -> dict:
	if not _can_read(doctype, name):
		return {"doctype": doctype, "name": name, "no_access": True}

	doc = frappe.get_doc(doctype, name)
	is_sales = doctype == "Sales Invoice"
	data = {
		"doctype": doctype,
		"name": name,
		"party_type": "Customer" if is_sales else "Supplier",
		"party": doc.customer if is_sales else doc.supplier,
		"party_name": doc.customer_name if is_sales else doc.supplier_name,
		"posting_date": doc.posting_date,
		"due_date": doc.due_date,
		"bill_no": None if is_sales else doc.get("bill_no"),
		"bill_date": None if is_sales else doc.get("bill_date"),
		"grand_total": doc.grand_total,
		"rounded_total": doc.get("rounded_total"),
		"outstanding_amount": doc.outstanding_amount,
		"status": doc.status,
		"currency": doc.currency,
		"is_return": doc.get("is_return"),
		"docstatus": doc.docstatus,
		"remarks": doc.get("remarks"),
		"item_count": len(doc.items),
		"items": [
			{
				"item_code": i.item_code,
				"item_name": i.item_name,
				"qty": i.qty,
				"uom": i.uom,
				"rate": i.rate,
				"amount": i.amount,
			}
			for i in doc.items[:MAX_ITEMS]
		],
	}
	if with_payments:
		data["payments"] = _payments_for_invoice(doctype, name)
	return data


def _payment_entry(name: str, with_invoices: bool = True) -> dict:
	if not _can_read("Payment Entry", name):
		return {"doctype": "Payment Entry", "name": name, "no_access": True}

	doc = frappe.get_doc("Payment Entry", name)
	is_receive = doc.payment_type == "Receive"
	data = {
		"doctype": "Payment Entry",
		"name": name,
		"payment_type": doc.payment_type,
		"party_type": doc.party_type,
		"party": doc.party,
		"party_name": doc.party_name,
		"mode_of_payment": doc.mode_of_payment,
		"posting_date": doc.posting_date,
		"reference_no": doc.reference_no,
		"reference_date": doc.reference_date,
		"amount": doc.received_amount if is_receive else doc.paid_amount,
		"currency": doc.paid_to_account_currency if is_receive else doc.paid_from_account_currency,
		"unallocated_amount": doc.unallocated_amount,
		"remarks": doc.remarks,
		"docstatus": doc.docstatus,
		"deductions": [{"account": d.account, "amount": d.amount} for d in doc.get("deductions") or []],
		"references": [],
	}
	for ref in doc.references:
		row = {
			"reference_doctype": ref.reference_doctype,
			"reference_name": ref.reference_name,
			"allocated_amount": ref.allocated_amount,
		}
		if with_invoices and ref.reference_doctype in INVOICE_DOCTYPES:
			row["invoice"] = _invoice(ref.reference_doctype, ref.reference_name, with_payments=False)
		data["references"].append(row)
	return data


def _journal_entry(name: str) -> dict:
	if not _can_read("Journal Entry", name):
		return {"doctype": "Journal Entry", "name": name, "no_access": True}

	doc = frappe.get_doc("Journal Entry", name)
	return {
		"doctype": "Journal Entry",
		"name": name,
		"voucher_type": doc.voucher_type,
		"posting_date": doc.posting_date,
		"user_remark": doc.user_remark,
		"cheque_no": doc.cheque_no,
		"cheque_date": doc.cheque_date,
		"mode_of_payment": doc.get("mode_of_payment"),
		"total_debit": doc.total_debit,
		"docstatus": doc.docstatus,
		"accounts": [
			{
				"account": a.account,
				"debit": a.debit_in_account_currency,
				"credit": a.credit_in_account_currency,
				"party_type": a.party_type,
				"party": a.party,
				"reference_type": a.reference_type,
				"reference_name": a.reference_name,
			}
			for a in doc.accounts
		],
	}


def _voucher(doctype: str, name: str) -> dict:
	if doctype == "Payment Entry":
		return _payment_entry(name)
	if doctype == "Journal Entry":
		return _journal_entry(name)
	if doctype in INVOICE_DOCTYPES:
		return _invoice(doctype, name)
	return {"doctype": doctype, "name": name}


def _linked_invoice_names(voucher: dict) -> list[tuple[str, str]]:
	return [
		(r["reference_doctype"], r["reference_name"])
		for r in voucher.get("references") or []
		if r["reference_doctype"] in INVOICE_DOCTYPES and not (r.get("invoice") or {}).get("no_access")
	]


def _files_for(pairs: list[tuple[str, str]]) -> list[dict]:
	by_doctype: dict[str, list[str]] = {}
	for doctype, name in pairs:
		by_doctype.setdefault(doctype, []).append(name)
	files = []
	for doctype, names in by_doctype.items():
		files.extend(_files(doctype, names))
	return files


def _bank_transaction(name: str) -> dict:
	doc = frappe.get_doc("Bank Transaction", name)
	matches = []
	file_pairs: list[tuple[str, str]] = []
	for row in doc.payment_entries:
		voucher = _voucher(row.payment_document, row.payment_entry)
		gl = []
		if not voucher.get("no_access"):
			gl = _gl_entries(row.payment_document, row.payment_entry)
			file_pairs.append((row.payment_document, row.payment_entry))
			file_pairs.extend(_linked_invoice_names(voucher))
		matches.append({
			"payment_document": row.payment_document,
			"payment_entry": row.payment_entry,
			"allocated_amount": row.allocated_amount,
			"reconciliation_type": row.get("reconciliation_type"),
			"voucher": voucher,
			"gl_entries": gl,
		})

	file_pairs.append(("Bank Transaction", name))
	return {
		"doctype": "Bank Transaction",
		"name": name,
		"date": doc.date,
		"deposit": doc.deposit,
		"withdrawal": doc.withdrawal,
		"currency": doc.currency,
		"description": doc.description,
		"reference_number": doc.reference_number,
		"transaction_type": doc.transaction_type,
		"bank_account": doc.bank_account,
		"company": doc.company,
		"status": doc.status,
		"allocated_amount": doc.allocated_amount,
		"unallocated_amount": doc.unallocated_amount,
		"party_type": doc.party_type,
		"party": doc.party,
		"matches": matches,
		"files": _files_for(file_pairs),
	}


@frappe.whitelist(methods=["GET"])
def get_document_peek(doctype: str, name: str) -> dict:
	"""Everything the peek drawer shows for one document."""
	if doctype not in PEEK_DOCTYPES:
		frappe.throw(_("Mint cannot preview {0}").format(_(doctype)))
	frappe.has_permission(doctype, "read", name, throw=True)

	if doctype == "Bank Transaction":
		return _bank_transaction(name)

	data = _voucher(doctype, name)
	data["gl_entries"] = _gl_entries(doctype, name)
	pairs = [(doctype, name)]
	if doctype == "Payment Entry":
		pairs.extend(_linked_invoice_names(data))
	data["files"] = _files_for(pairs)
	return data


@frappe.whitelist(methods=["GET"])
def get_party_summary(party_type: str, party: str, company: str | None = None) -> dict:
	"""Balance, open invoices and the last five payments of a customer or supplier."""
	if party_type not in PARTY_DOCTYPES:
		frappe.throw(_("Mint can only summarise customers and suppliers"))
	frappe.has_permission(party_type, "read", party, throw=True)

	from erpnext.accounts.utils import get_balance_on

	name_field, invoice_doctype, invoice_party_field = PARTY_DOCTYPES[party_type]
	balance = get_balance_on(party_type=party_type, party=party, company=company) if company else None

	invoice_filters = {invoice_party_field: party, "docstatus": 1}
	if company:
		invoice_filters["company"] = company
	open_filters = {**invoice_filters, "outstanding_amount": [">", 0.005]}

	open_invoices = frappe.get_all(
		invoice_doctype,
		filters=open_filters,
		fields=["name", "posting_date", "due_date", "grand_total", "outstanding_amount", "status"],
		order_by="posting_date asc, name asc",
		limit=MAX_OPEN_INVOICES,
	)
	payment_filters = {"party_type": party_type, "party": party, "docstatus": 1}
	if company:
		payment_filters["company"] = company
	payments = frappe.get_all(
		"Payment Entry",
		filters=payment_filters,
		fields=[
			"name",
			"posting_date",
			"payment_type",
			"paid_amount",
			"received_amount",
			"mode_of_payment",
			"reference_no",
		],
		order_by="posting_date desc, creation desc",
		limit=5,
	)
	return {
		"doctype": "Party",
		"party_type": party_type,
		"party": party,
		"party_name": frappe.db.get_value(party_type, party, name_field) or party,
		"company": company,
		"balance": balance,
		"invoice_doctype": invoice_doctype,
		"invoice_count": frappe.db.count(invoice_doctype, invoice_filters),
		"open_invoice_count": frappe.db.count(invoice_doctype, open_filters),
		"open_invoices": open_invoices,
		"payments": payments,
	}


@frappe.whitelist(methods=["GET"])
def get_matched_summary(bank_account: str, from_date: str, to_date: str) -> dict:
	"""Party and matched vouchers (with their invoices) for each reconciled bank line in the range.

	Feeds the "Party" and "Matched to" columns of the bank transactions list.
	"""
	frappe.has_permission("Bank Transaction", "read", throw=True)

	transactions = frappe.get_list(
		"Bank Transaction",
		filters={
			"bank_account": bank_account,
			"docstatus": 1,
			"date": ["between", [from_date, to_date]],
			"allocated_amount": [">", 0],
		},
		pluck="name",
		limit=0,
	)
	if not transactions:
		return {}

	rows = frappe.get_all(
		"Bank Transaction Payments",
		filters={"parent": ["in", transactions], "parenttype": "Bank Transaction"},
		fields=["parent", "payment_document", "payment_entry", "allocated_amount", "idx"],
		order_by="parent asc, idx asc",
	)

	pe_names = [r.payment_entry for r in rows if r.payment_document == "Payment Entry"]
	je_names = [r.payment_entry for r in rows if r.payment_document == "Journal Entry"]

	pe_party = {
		p.name: p
		for p in frappe.get_all(
			"Payment Entry",
			filters={"name": ["in", pe_names]},
			fields=["name", "party_type", "party", "party_name"],
		)
	} if pe_names else {}
	pe_invoices: dict[str, list[dict]] = {}
	if pe_names:
		for ref in frappe.get_all(
			"Payment Entry Reference",
			filters={"parent": ["in", pe_names], "parenttype": "Payment Entry"},
			fields=["parent", "reference_doctype", "reference_name"],
			order_by="idx asc",
		):
			pe_invoices.setdefault(ref.parent, []).append(
				{"doctype": ref.reference_doctype, "name": ref.reference_name}
			)
	je_party: dict[str, dict] = {}
	if je_names:
		for acc in frappe.get_all(
			"Journal Entry Account",
			filters={"parent": ["in", je_names], "parenttype": "Journal Entry", "party": ["is", "set"]},
			fields=["parent", "party_type", "party"],
			order_by="idx asc",
		):
			je_party.setdefault(acc.parent, {"party_type": acc.party_type, "party": acc.party, "party_name": acc.party})

	summary: dict[str, dict] = {}
	for r in rows:
		entry = summary.setdefault(r.parent, {"party_type": None, "party": None, "party_name": None, "matches": []})
		party = pe_party.get(r.payment_entry) if r.payment_document == "Payment Entry" else je_party.get(r.payment_entry)
		if party and not entry["party"]:
			entry["party_type"] = party.get("party_type")
			entry["party"] = party.get("party")
			entry["party_name"] = party.get("party_name")
		entry["matches"].append({
			"doctype": r.payment_document,
			"name": r.payment_entry,
			"allocated_amount": r.allocated_amount,
			"invoices": pe_invoices.get(r.payment_entry, []) if r.payment_document == "Payment Entry" else [],
		})
	return summary
