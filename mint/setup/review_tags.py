"""Default review tags for bank transactions (Mint Tag)."""

import frappe

DEFAULT_TAGS = [
	# (tag, colour, group, description)
	("CA query", "red", "Review", "The CA has an open question on this line"),
	("Follow up", "yellow", "Review", "Something still needs chasing"),
	("CA verified", "green", "Review", "Checked by the CA, nothing left to do"),
	("Missing bill", "orange", "Documents", "No supporting bill or document yet"),
	("Bill not matching", "orange", "Documents", "Amount or party differs from the bill"),
	("TDS check", "violet", "Tax", "TDS deducted or claimed, certificate to check"),
	("VAT check", "magenta", "Tax", "VAT amount or credit to confirm"),
	("Inter-bank transfer", "blue", "Nature", "Transfer between own bank accounts"),
	("Bank charge", "aqua", "Nature", "Bank fees and commissions"),
	("Advance", "blue", "Nature", "Advance to a supplier or from a customer"),
	("Refund", "aqua", "Nature", "Refund paid or received"),
	("Director / personal", "magenta", "Nature", "Personal or director item to reclassify"),
]


def ensure_default_tags():
	"""Create the default tags once, when the list is empty. Runs after migrate."""
	if not frappe.db.table_exists("Mint Tag") or frappe.db.count("Mint Tag"):
		return
	for i, (tag, color, group, description) in enumerate(DEFAULT_TAGS):
		frappe.get_doc({
			"doctype": "Mint Tag",
			"tag_name": tag,
			"color": color,
			"tag_group": group,
			"description": description,
			"sort_order": i,
		}).insert(ignore_permissions=True)
