import { atom, useAtom, useAtomValue, useSetAtom } from "jotai"
import { createContext, useCallback, useContext } from "react"
import { useFrappeGetCall } from "frappe-react-sdk"
import dayjs from "dayjs"
import { bankRecDateAtom, selectedBankAccountAtom } from "../BankReconciliation/bankRecAtoms"

/** A document (or a party) shown in the peek drawer */
export interface PeekRef {
    doctype: string,
    name: string,
    /** Only for doctype "Party": Customer or Supplier */
    partyType?: string,
    /** Short label for the breadcrumb, when the name is long (party names) */
    label?: string,
}

export const PEEKABLE_DOCTYPES = ['Bank Transaction', 'Payment Entry', 'Journal Entry', 'Sales Invoice', 'Purchase Invoice']
export const PEEKABLE_PARTY_TYPES = ['Customer', 'Supplier']

export const canPeek = (doctype?: string | null, partyType?: string | null) => {
    if (!doctype) return false
    if (doctype === 'Party') return !!partyType && PEEKABLE_PARTY_TYPES.includes(partyType)
    return PEEKABLE_DOCTYPES.includes(doctype)
}

/** The drawer's history: the last entry is the one on screen. Lives at page level, so it survives tab switches. */
export const peekStackAtom = atom<PeekRef[]>([])
export type PeekTab = 'Details' | 'Comments' | 'Ledger' | 'Files'
export const peekTabAtom = atom<PeekTab>('Details')

/** True inside the drawer: links there push onto the history instead of starting a new one */
export const PeekDrawerContext = createContext(false)

const sameRef = (a?: PeekRef, b?: PeekRef) => !!a && !!b && a.doctype === b.doctype && a.name === b.name && a.partyType === b.partyType

export const usePeek = () => {
    const [stack, setStack] = useAtom(peekStackAtom)
    const setTab = useSetAtom(peekTabAtom)

    const openRoot = useCallback((ref: PeekRef) => {
        setStack([ref])
        setTab('Details')
    }, [setStack, setTab])

    const push = useCallback((ref: PeekRef) => {
        setStack(s => sameRef(s[s.length - 1], ref) ? s : [...s, ref])
        setTab('Details')
    }, [setStack, setTab])

    const back = useCallback(() => {
        setStack(s => s.slice(0, -1))
        setTab('Details')
    }, [setStack, setTab])

    const backTo = useCallback((index: number) => {
        setStack(s => s.slice(0, index + 1))
        setTab('Details')
    }, [setStack, setTab])

    const close = useCallback(() => setStack([]), [setStack])

    return {
        stack,
        current: stack[stack.length - 1] as PeekRef | undefined,
        isOpen: stack.length > 0,
        openRoot,
        push,
        back,
        backTo,
        close,
    }
}

/** Open from a table (new history) or from inside the drawer (push) */
export const usePeekOpener = () => {
    const inDrawer = useContext(PeekDrawerContext)
    const { openRoot, push } = usePeek()
    return inDrawer ? push : openRoot
}

/** Whole days from `from` to `to` (positive when `to` is later) */
export const daysBetween = (from?: string | null, to?: string | null) => {
    if (!from || !to) return null
    return dayjs(to).startOf('day').diff(dayjs(from).startOf('day'), 'day')
}

export const getPeekCacheKey = (ref: PeekRef) => ref.doctype === 'Party' ? `mint-peek-party-${ref.partyType}-${ref.name}` : `mint-peek-${ref.doctype}-${ref.name}`

/* ---------- API types ---------- */

export interface PeekFile {
    name: string,
    file_name: string,
    file_url: string,
    is_private: 0 | 1,
    file_size?: number,
    attached_to_doctype: string,
    attached_to_name: string,
}

export interface PeekGLEntry {
    account: string,
    debit: number,
    credit: number,
    party_type?: string | null,
    party?: string | null,
    against_voucher_type?: string | null,
    against_voucher?: string | null,
    cost_center?: string | null,
}

export interface PeekItem {
    item_code: string,
    item_name: string,
    qty: number,
    uom: string,
    rate: number,
    amount: number,
}

export interface PeekInvoicePayment {
    doctype: string,
    name: string,
    allocated_amount: number,
    posting_date?: string,
    mode_of_payment?: string | null,
}

export interface PeekInvoice {
    doctype: 'Sales Invoice' | 'Purchase Invoice',
    name: string,
    no_access?: boolean,
    party_type: 'Customer' | 'Supplier',
    party: string,
    party_name: string,
    posting_date: string,
    due_date?: string | null,
    bill_no?: string | null,
    bill_date?: string | null,
    grand_total: number,
    rounded_total?: number | null,
    outstanding_amount: number,
    status: string,
    currency: string,
    is_return?: 0 | 1,
    docstatus: number,
    remarks?: string | null,
    item_count: number,
    items: PeekItem[],
    payments?: PeekInvoicePayment[],
    gl_entries?: PeekGLEntry[],
    files?: PeekFile[],
}

export interface PeekPaymentEntry {
    doctype: 'Payment Entry',
    name: string,
    no_access?: boolean,
    payment_type: 'Receive' | 'Pay' | 'Internal Transfer',
    party_type?: string | null,
    party?: string | null,
    party_name?: string | null,
    mode_of_payment?: string | null,
    posting_date: string,
    reference_no?: string | null,
    reference_date?: string | null,
    amount: number,
    currency: string,
    unallocated_amount: number,
    remarks?: string | null,
    docstatus: number,
    deductions: { account: string, amount: number }[],
    references: { reference_doctype: string, reference_name: string, allocated_amount: number, invoice?: PeekInvoice }[],
    gl_entries?: PeekGLEntry[],
    files?: PeekFile[],
}

export interface PeekJournalEntry {
    doctype: 'Journal Entry',
    name: string,
    no_access?: boolean,
    voucher_type: string,
    posting_date: string,
    user_remark?: string | null,
    cheque_no?: string | null,
    cheque_date?: string | null,
    mode_of_payment?: string | null,
    total_debit: number,
    docstatus: number,
    accounts: { account: string, debit: number, credit: number, party_type?: string | null, party?: string | null, reference_type?: string | null, reference_name?: string | null }[],
    gl_entries?: PeekGLEntry[],
    files?: PeekFile[],
}

export type PeekVoucher = PeekPaymentEntry | PeekJournalEntry | PeekInvoice | { doctype: string, name: string, no_access?: boolean }

export interface PeekMatch {
    payment_document: string,
    payment_entry: string,
    allocated_amount: number,
    reconciliation_type?: 'Matched' | 'Voucher Created' | null,
    voucher: PeekVoucher,
    gl_entries: PeekGLEntry[],
}

export interface PeekBankTransaction {
    doctype: 'Bank Transaction',
    name: string,
    date: string,
    deposit: number,
    withdrawal: number,
    currency: string,
    description?: string | null,
    reference_number?: string | null,
    transaction_type?: string | null,
    bank_account: string,
    company: string,
    status: string,
    allocated_amount: number,
    unallocated_amount: number,
    party_type?: string | null,
    party?: string | null,
    matches: PeekMatch[],
    files: PeekFile[],
}

export interface PeekParty {
    doctype: 'Party',
    party_type: 'Customer' | 'Supplier',
    party: string,
    party_name: string,
    company?: string | null,
    balance?: number | null,
    invoice_doctype: string,
    invoice_count: number,
    open_invoice_count: number,
    open_invoices: { name: string, posting_date: string, due_date?: string | null, grand_total: number, outstanding_amount: number, status: string }[],
    payments: { name: string, posting_date: string, payment_type: string, paid_amount: number, received_amount: number, mode_of_payment?: string | null, reference_no?: string | null }[],
}

export const usePeekDocument = (ref: PeekRef) => {
    const isParty = ref.doctype === 'Party'
    const company = useAtomValue(selectedBankAccountAtom)?.company
    return useFrappeGetCall<{ message: PeekBankTransaction | PeekPaymentEntry | PeekJournalEntry | PeekInvoice | PeekParty }>(
        isParty ? 'mint.apis.peek.get_party_summary' : 'mint.apis.peek.get_document_peek',
        isParty ? { party_type: ref.partyType, party: ref.name, company } : { doctype: ref.doctype, name: ref.name },
        getPeekCacheKey(ref) + (isParty ? `-${company ?? ''}` : ''),
        { revalidateOnFocus: false }
    )
}

/* ---------- Party and "Matched to" columns of the bank transactions list ---------- */

export interface MatchedSummaryEntry {
    party_type?: string | null,
    party?: string | null,
    party_name?: string | null,
    matches: { doctype: string, name: string, allocated_amount: number, invoices: { doctype: string, name: string }[] }[],
}

export const getMatchedSummaryCacheKey = (bankAccount?: string, fromDate?: string, toDate?: string) => `bank-reconciliation-matched-summary-${bankAccount}-${fromDate}-${toDate}`

export const useGetMatchedSummary = () => {
    const bankAccount = useAtomValue(selectedBankAccountAtom)
    const dates = useAtomValue(bankRecDateAtom)
    return useFrappeGetCall<{ message: Record<string, MatchedSummaryEntry> }>('mint.apis.peek.get_matched_summary', {
        bank_account: bankAccount?.name,
        from_date: dates.fromDate,
        to_date: dates.toDate,
    }, bankAccount ? getMatchedSummaryCacheKey(bankAccount.name, dates.fromDate, dates.toDate) : null, {
        revalidateOnFocus: false
    })
}

/** Short form of a voucher name for tight columns: ACC-PAY-2026-09781 → PAY-09781, YTSI-2083/84-01856 → SI-01856 */
export const shortVoucherName = (name: string) => {
    return name
        .replace(/^ACC-/, '')
        .replace(/-(\d{4})-(\d+)$/, '-$2')
        .replace(/^[A-Z]*SI(NV)?-.*-(\d+)$/, 'SI-$2')
        .replace(/^[A-Z]*PI(NV)?-.*-(\d+)$/, 'PI-$2')
}

/** Is the user typing somewhere? Keyboard shortcuts stay out of the way then. */
export const isTypingTarget = (target: EventTarget | null) => {
    const el = target as HTMLElement | null
    if (!el) return false
    const tag = el.tagName
    return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable
}

/** Is a modal dialog open? Its own Esc handling wins then. */
export const isDialogOpen = () => !!document.querySelector('[role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"]')
