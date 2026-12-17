"""Review comments and coloured tags on bank transactions (for the CA's statement review).

Comments are ordinary Frappe comments on the Bank Transaction, so they also show in
the desk timeline. Tags are ordinary Frappe tags (_user_tags); Mint Tag only adds a
colour and a group to a tag name.
"""

import frappe
from frappe import _
from frappe.desk.doctype.tag.tag import update_tags
from frappe.desk.form.utils import add_comment as frappe_add_comment
from frappe.query_builder.functions import Count
from frappe.utils import escape_html

BANK_TRANSACTION = "Bank Transaction"


def _check_read(name: str) -> None:
	frappe.has_permission(BANK_TRANSACTION, "read", name, throw=True)


def _split_tags(value: str | None) -> list[str]:
	return [t for t in (value or "").split(",") if t.strip()]


@frappe.whitelist(methods=["GET"])
def get_mint_tags() -> list[dict]:
	"""Tags offered in Mint, with colour and group."""
	frappe.has_permission(BANK_TRANSACTION, "read", throw=True)
	return frappe.get_all(
		"Mint Tag",
		filters={"disabled": 0},
		fields=["name", "color", "tag_group", "description", "sort_order"],
		order_by="sort_order asc, name asc",
	)


@frappe.whitelist(methods=["GET"])
def get_review_summary(bank_account: str, from_date: str, to_date: str) -> dict:
	"""Tags and comment count of every bank line in the range, for the list view."""
	frappe.has_permission(BANK_TRANSACTION, "read", throw=True)
	rows = frappe.get_list(
		BANK_TRANSACTION,
		filters={"bank_account": bank_account, "docstatus": 1, "date": ["between", [from_date, to_date]]},
		fields=["name", "_user_tags"],
		limit=0,
	)
	if not rows:
		return {}

	comment = frappe.qb.DocType("Comment")
	counts = dict(
		frappe.qb.from_(comment)
		.select(comment.reference_name, Count(comment.name))
		.where(comment.reference_doctype == BANK_TRANSACTION)
		.where(comment.comment_type == "Comment")
		.where(comment.reference_name.isin([r.name for r in rows]))
		.groupby(comment.reference_name)
		.run()
	)

	summary = {}
	for r in rows:
		tags = _split_tags(r._user_tags)
		count = counts.get(r.name, 0)
		if tags or count:
			summary[r.name] = {"tags": tags, "comment_count": count}
	return summary


@frappe.whitelist(methods=["GET"])
def get_comments(bank_transaction: str) -> dict:
	"""Comments on one bank line, oldest first, plus its tags."""
	_check_read(bank_transaction)
	is_admin = "System Manager" in frappe.get_roles()
	comments = frappe.get_all(
		"Comment",
		filters={
			"reference_doctype": BANK_TRANSACTION,
			"reference_name": bank_transaction,
			"comment_type": "Comment",
		},
		fields=["name", "content", "comment_email", "comment_by", "creation", "owner"],
		order_by="creation asc",
	)
	for c in comments:
		c["can_delete"] = is_admin or c.owner == frappe.session.user
	return {
		"comments": comments,
		"tags": _split_tags(frappe.db.get_value(BANK_TRANSACTION, bank_transaction, "_user_tags")),
	}


@frappe.whitelist(methods=["POST"])
def add_comment(bank_transaction: str, content: str) -> dict:
	"""Add a comment. Plain text in; line breaks are kept."""
	_check_read(bank_transaction)
	text = (content or "").strip()
	if not text:
		frappe.throw(_("Write a comment first"))
	html = "<p>" + escape_html(text).replace("\n", "<br>") + "</p>"
	comment = frappe_add_comment(
		BANK_TRANSACTION, bank_transaction, html, frappe.session.user, frappe.utils.get_fullname()
	)
	return comment.as_dict()


@frappe.whitelist(methods=["POST"])
def delete_comment(comment: str) -> None:
	"""Delete a comment: your own, or any if you are a System Manager."""
	doc = frappe.get_doc("Comment", comment)
	if doc.reference_doctype != BANK_TRANSACTION or doc.comment_type != "Comment":
		frappe.throw(_("Mint can only delete comments on bank transactions"))
	_check_read(doc.reference_name)
	if doc.owner != frappe.session.user and "System Manager" not in frappe.get_roles():
		frappe.throw(_("You can only delete your own comments"), frappe.PermissionError)
	frappe.delete_doc("Comment", comment, ignore_permissions=True)


@frappe.whitelist(methods=["POST"])
def set_tags(bank_transaction: str, add: str | list | None = None, remove: str | list | None = None) -> list[str]:
	"""Add and/or remove tags on one bank line. Returns its tags after the change.

	Review tags only need read access, like comments: the CA reviewing the statement
	often has read-only access to Bank Transaction. Frappe's own tag helper asks for
	write access, so the tags are written here. Only enabled Mint Tags can be added.
	"""
	_check_read(bank_transaction)
	add_list = [t.strip() for t in (frappe.parse_json(add) if add else []) if t and t.strip()]
	remove_list = {t.strip().lower() for t in (frappe.parse_json(remove) if remove else []) if t and t.strip()}

	allowed = set(frappe.get_all("Mint Tag", filters={"disabled": 0, "name": ["in", add_list or [""]]}, pluck="name"))
	unknown = [t for t in add_list if t not in allowed]
	if unknown:
		frappe.throw(_("Not a Mint tag: {0}").format(", ".join(unknown)))

	tags = [t for t in _split_tags(frappe.db.get_value(BANK_TRANSACTION, bank_transaction, "_user_tags")) if t.lower() not in remove_list]
	for tag in add_list:
		if tag not in tags:
			if not frappe.db.exists("Tag", tag):
				frappe.get_doc({"doctype": "Tag", "name": tag}).insert(ignore_permissions=True)
			tags.append(tag)

	value = ",".join(tags)
	frappe.db.set_value(BANK_TRANSACTION, bank_transaction, "_user_tags", value, update_modified=False)
	doc = frappe.get_lazy_doc(BANK_TRANSACTION, bank_transaction)
	doc.flags.ignore_permissions = True  # read access was checked above
	update_tags(doc, value)
	return _split_tags(frappe.db.get_value(BANK_TRANSACTION, bank_transaction, "_user_tags"))
