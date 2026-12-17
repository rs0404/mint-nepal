import { useEffect, useMemo, useState } from "react"
import { useAtom, useAtomValue } from "jotai"
import { useFrappePostCall, useSWRConfig } from "frappe-react-sdk"
import { toast } from "sonner"
import { AlertTriangle, ArrowLeft, CheckCircle2, ChevronDown, ChevronUp, Download, ExternalLink, FileText, Image as ImageIcon, Info, RotateCcw, Undo2, X, XCircle } from "lucide-react"
import DualDate from "@/components/common/DualDate"
import ErrorBanner from "@/components/ui/error-banner"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Skeleton } from "@/components/ui/skeleton"
import { formatCurrency } from "@/lib/numbers"
import { slug } from "@/lib/frappe"
import { cn } from "@/lib/utils"
import _ from "@/lib/translate"
import { calendarModeAtom } from "@/lib/nepaliDate"
import { selectedBankAccountAtom } from "../BankReconciliation/bankRecAtoms"
import PeekLink from "./PeekLink"
import {
    daysBetween, isDialogOpen, isTypingTarget, PeekBankTransaction, PeekDrawerContext, PeekFile, PeekGLEntry, PeekInvoice,
    PeekJournalEntry, PeekMatch, PeekParty, PeekPaymentEntry, PeekRef, PeekTab, peekTabAtom, PeekVoucher, shortVoucherName, usePeek, usePeekDocument
} from "./peek"
import { CommentsPanel, ReviewTags, useComments } from "./review"

/**
 * Side drawer that previews a bank line, voucher, invoice or party without leaving Mint.
 * Rendered once at page level, so it stays open while the user switches tabs.
 */
const PeekDrawer = () => {
    const { stack, current, back, backTo, close } = usePeek()
    // Re-render dates when the BS/AD toggle changes
    useAtomValue(calendarModeAtom)

    useEffect(() => {
        if (!current) return
        const onKeyDown = (e: KeyboardEvent) => {
            if (e.key !== 'Escape' || e.defaultPrevented || isTypingTarget(e.target) || isDialogOpen()) return
            e.preventDefault()
            if (stack.length > 1) back()
            else close()
        }
        window.addEventListener('keydown', onKeyDown)
        return () => window.removeEventListener('keydown', onKeyDown)
    }, [current, stack.length, back, close])

    if (!current) return null

    const deskDoctype = current.doctype === 'Party' ? current.partyType : current.doctype

    return <aside aria-label={_("Document preview")}
        className="w-[420px] shrink-0 sticky top-4 self-start max-h-[calc(100vh-2rem)] overflow-y-auto rounded-lg border bg-card p-3 text-sm shadow-sm">
        <PeekDrawerContext.Provider value={true}>
            <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-1 min-w-0 flex-wrap">
                    {stack.length > 1 && <Button variant='ghost' size='icon' className="size-7" onClick={back} aria-label={_("Back")} title={_("Back (Esc)")}>
                        <ArrowLeft />
                    </Button>}
                    {stack.map((ref, i) => <span key={`${ref.doctype}-${ref.name}-${i}`} className="flex items-center gap-1 min-w-0">
                        {i > 0 && <span className="text-muted-foreground">›</span>}
                        {i < stack.length - 1 ?
                            <button type="button" className="text-muted-foreground hover:text-foreground hover:underline truncate max-w-[110px]" onClick={() => backTo(i)} title={ref.name}>
                                {crumbLabel(ref)}
                            </button> :
                            <span className="font-semibold truncate max-w-[260px]" title={ref.name}>{crumbLabel(ref, true)}</span>}
                    </span>)}
                </div>
                <div className="flex items-center gap-1 shrink-0">
                    {deskDoctype && <Button variant='ghost' size='icon' className="size-7" asChild title={_("Open in desk")}>
                        <a href={`/app/${slug(deskDoctype)}/${encodeURIComponent(current.name)}`} target="_blank" rel="noreferrer" aria-label={_("Open in desk")}><ExternalLink /></a>
                    </Button>}
                    <Button variant='ghost' size='icon' className="size-7" onClick={close} aria-label={_("Close")} title={_("Close (Esc)")}>
                        <X />
                    </Button>
                </div>
            </div>
            <p className="text-[11px] text-muted-foreground mb-2">{_("Stays open when you switch tabs. Esc goes back or closes.")}</p>
            <PeekContent key={`${current.doctype}-${current.partyType ?? ''}-${current.name}`} peekRef={current} />
        </PeekDrawerContext.Provider>
    </aside>
}

const crumbLabel = (ref: PeekRef, full = false) => {
    if (ref.doctype === 'Party') return full ? (ref.label ?? ref.name) : (ref.label ?? ref.name).split(' ')[0]
    return full ? ref.name : shortVoucherName(ref.name)
}

const PeekContent = ({ peekRef }: { peekRef: PeekRef }) => {
    const { data, error, isLoading } = usePeekDocument(peekRef)

    if (error) return <ErrorBanner error={error} />
    if (isLoading || !data) return <div className="flex flex-col gap-2 py-2">
        <Skeleton className="h-6 w-1/2" />
        <Skeleton className="h-20 w-full" />
        <Skeleton className="h-20 w-full" />
    </div>

    const doc = data.message
    switch (doc.doctype) {
        case 'Bank Transaction': return <BankTransactionPeek doc={doc as PeekBankTransaction} />
        case 'Payment Entry': return <PaymentEntryPeek doc={doc as PeekPaymentEntry} />
        case 'Journal Entry': return <JournalEntryPeek doc={doc as PeekJournalEntry} />
        case 'Sales Invoice':
        case 'Purchase Invoice': return <InvoicePeek doc={doc as PeekInvoice} />
        case 'Party': return <PartyPeek doc={doc as PeekParty} />
        default: return null
    }
}

/* ---------- Shared bits ---------- */

const Field = ({ label, children, className }: { label: string, children: React.ReactNode, className?: string }) => {
    return <div className={cn("flex flex-col gap-0.5 min-w-0", className)}>
        <span className="text-[11px] text-muted-foreground">{label}</span>
        <div className="min-w-0 break-words">{children}</div>
    </div>
}

const Card = ({ children, className }: { children: React.ReactNode, className?: string }) => {
    return <div className={cn("rounded-md border p-2.5 flex flex-col gap-2", className)}>{children}</div>
}

const NotSet = () => <span className="text-amber-600 dark:text-amber-400">{_("Not set")}</span>

const NoAccess = ({ doctype, name }: { doctype: string, name: string }) => <Card>
    <div className="flex items-center justify-between gap-2"><span className="font-mono text-xs">{name}</span><Badge variant='outline'>{_(doctype)}</Badge></div>
    <span className="text-xs text-muted-foreground">{_("You don't have permission to see this document.")}</span>
</Card>

const PeekTabs = ({ tabs, counts = {} }: { tabs: PeekTab[], counts?: Partial<Record<PeekTab, number>> }) => {
    const [tab, setTab] = useAtom(peekTabAtom)
    const active = tabs.includes(tab) ? tab : 'Details'
    return <div className="flex border-b mb-2 -mx-0.5" role="tablist">
        {tabs.map(t => <button key={t} type="button" role="tab" aria-selected={active === t}
            onClick={() => setTab(t)}
            className={cn("px-3 py-1.5 text-xs border-b-2 -mb-px", active === t ? "border-primary font-semibold" : "border-transparent text-muted-foreground hover:text-foreground")}>
            {_(t)}
            {(counts[t] ?? 0) > 0 && <span className="ml-1 rounded-full bg-primary/10 text-primary px-1.5 text-[10px] font-semibold">{counts[t]}</span>}
        </button>)}
    </div>
}

const useActiveTab = (tabs: PeekTab[]) => {
    const tab = useAtomValue(peekTabAtom)
    return tabs.includes(tab) ? tab : 'Details'
}

/** "paid 19 days after invoice" */
const PaidGap = ({ invoiceDate, paymentDate }: { invoiceDate?: string | null, paymentDate?: string | null }) => {
    const gap = daysBetween(invoiceDate, paymentDate)
    if (gap === null) return null
    const text = gap === 0 ? _("paid the same day") :
        gap > 0 ? (gap === 1 ? _("paid 1 day after invoice") : _("paid {0} days after invoice", [String(gap)])) :
            (gap === -1 ? _("paid 1 day before invoice date") : _("paid {0} days before invoice date", [String(-gap)]))
    return <span className="text-[11px] text-muted-foreground">{text}</span>
}

const StatusText = ({ status }: { status: string }) => {
    const good = status === 'Paid' || status === 'Reconciled' || status === 'Submitted'
    return <span className={cn("text-xs", good ? "text-green-600 dark:text-green-500" : status === 'Cancelled' ? "text-destructive" : "text-amber-600 dark:text-amber-400")}>{_(status)}</span>
}

/* ---------- Items ---------- */

const ItemsList = ({ invoice, defaultOpen = false }: { invoice: PeekInvoice, defaultOpen?: boolean }) => {
    const [open, setOpen] = useState(defaultOpen)
    return <div className="flex flex-col gap-1">
        <button type="button" onClick={(e) => { e.stopPropagation(); setOpen(o => !o) }}
            className="flex items-center gap-1 text-xs text-primary hover:underline w-fit" aria-expanded={open}>
            {open ? <ChevronUp className="size-3.5" /> : <ChevronDown className="size-3.5" />}
            {_("Items ({0})", [String(invoice.item_count)])}
        </button>
        {open && <div className="flex flex-col">
            {invoice.items.map((item, i) => <div key={`${item.item_code}-${i}`} className="flex justify-between gap-3 border-t py-1.5 text-xs">
                <div className="min-w-0">
                    <span className="font-mono text-[11px] text-muted-foreground">{item.item_code}</span>
                    <div className="break-words">{item.item_name}</div>
                </div>
                <div className="text-right shrink-0">
                    <div className="text-muted-foreground">{item.qty} {item.uom} × {formatCurrency(item.rate, invoice.currency)}</div>
                    <div className="font-medium">{formatCurrency(item.amount, invoice.currency)}</div>
                </div>
            </div>)}
            {invoice.item_count > invoice.items.length && <span className="text-[11px] text-muted-foreground border-t pt-1">
                {_("Showing {0} of {1} items. Open in desk for the rest.", [String(invoice.items.length), String(invoice.item_count)])}
            </span>}
        </div>}
    </div>
}

/** Invoice inside a payment: customer or supplier, dates, total, items */
const InvoiceCard = ({ invoice, paymentDate, allocated }: { invoice: PeekInvoice, paymentDate?: string, allocated?: number }) => {
    if (invoice.no_access) return <NoAccess doctype={invoice.doctype} name={invoice.name} />
    const isSales = invoice.doctype === 'Sales Invoice'
    return <Card>
        <div className="flex items-start justify-between gap-2">
            <PeekLink doctype={invoice.doctype} name={invoice.name} className="font-mono text-xs" />
            <Badge variant='secondary' className="text-[11px]">{_(invoice.doctype)}</Badge>
        </div>
        <div>
            <PeekLink doctype="Party" partyType={invoice.party_type} name={invoice.party} label={invoice.party_name}>{invoice.party_name}</PeekLink>
            <div className="text-[11px] text-muted-foreground">
                {isSales ? _("Customer") : _("Supplier")}
                {invoice.bill_no ? ` · ${_("bill no {0}", [invoice.bill_no])}` : ''}
            </div>
        </div>
        <div className="grid grid-cols-2 gap-2">
            <Field label={_("Invoice date")}><DualDate date={invoice.posting_date} stacked /></Field>
            <Field label={_("Grand total")}>
                <div className="font-medium">{formatCurrency(invoice.grand_total, invoice.currency)}</div>
                <StatusText status={invoice.status} />
            </Field>
        </div>
        {paymentDate && <PaidGap invoiceDate={invoice.posting_date} paymentDate={paymentDate} />}
        {allocated !== undefined && Math.abs(allocated - invoice.grand_total) > 0.01 && <span className="text-[11px] text-muted-foreground">
            {_("This payment settles {0} of it", [formatCurrency(allocated, invoice.currency) ?? ''])}
        </span>}
        <RoundingNote invoice={invoice} />
        <ItemsList invoice={invoice} />
    </Card>
}

const RoundingNote = ({ invoice }: { invoice: PeekInvoice }) => {
    if (!(invoice.outstanding_amount > 0 && invoice.outstanding_amount < 0.01)) return null
    return <span className="text-[11px] text-amber-600 dark:text-amber-400 flex items-center gap-1">
        <AlertTriangle className="size-3" />
        {_("{0} left over from rounding, so the status still says {1}", [String(invoice.outstanding_amount), _(invoice.status)])}
    </span>
}

/* ---------- Payment and journal entry blocks (used in the bank line view and their own views) ---------- */

const PaymentEntryBody = ({ pe, compact = false }: { pe: PeekPaymentEntry, compact?: boolean }) => {
    const invoices = pe.references.filter(r => r.invoice)
    const others = pe.references.filter(r => !r.invoice)
    return <>
        {pe.party && <div>
            <PeekLink doctype="Party" partyType={pe.party_type} name={pe.party} label={pe.party_name ?? pe.party} className={compact ? "" : "text-base font-medium"}>{pe.party_name ?? pe.party}</PeekLink>
            <div className="text-[11px] text-muted-foreground">{_(pe.party_type ?? '')}</div>
        </div>}
        <div className="grid grid-cols-2 gap-2">
            <Field label={_("Mode of payment")}>{pe.mode_of_payment ?? <NotSet />}</Field>
            <Field label={_("Payment date")}><DualDate date={pe.posting_date} stacked /></Field>
            <Field label={pe.payment_type === 'Receive' ? _("Received") : _("Paid")}><span className="font-medium">{formatCurrency(pe.amount, pe.currency)}</span></Field>
            <Field label={_("Reference no")}><span className="break-all">{pe.reference_no || '—'}</span></Field>
            {pe.deductions.map((d, i) => <Field key={i} label={_("Deduction {0}", [d.account.split(' - ').slice(0, 2).join(' ')])}>
                {formatCurrency(d.amount, pe.currency)}
            </Field>)}
            {pe.unallocated_amount > 0.005 && <Field label={_("Unallocated")}>{formatCurrency(pe.unallocated_amount, pe.currency)}</Field>}
        </div>
        {invoices.length > 0 && <div className="flex flex-col gap-2 pl-3 border-l">
            <span className="text-[11px] text-muted-foreground">{invoices.length === 1 ? _("Against 1 invoice") : _("Against {0} invoices", [String(invoices.length)])}</span>
            {invoices.map(r => <InvoiceCard key={r.reference_name} invoice={r.invoice as PeekInvoice} paymentDate={pe.posting_date} allocated={r.allocated_amount} />)}
        </div>}
        {others.length > 0 && <div className="flex flex-col gap-1 pl-3 border-l text-xs">
            {others.map(r => <div key={r.reference_name} className="flex justify-between gap-2">
                <span>{_(r.reference_doctype)} <PeekLink doctype={r.reference_doctype} name={r.reference_name} className="font-mono" /></span>
                <span>{formatCurrency(r.allocated_amount, pe.currency)}</span>
            </div>)}
        </div>}
        {pe.references.length === 0 && <span className="text-[11px] text-amber-600 dark:text-amber-400 flex items-center gap-1">
            <Info className="size-3" />{_("Advance payment, no invoice linked yet")}
        </span>}
    </>
}

const JournalEntryBody = ({ je }: { je: PeekJournalEntry }) => {
    return <>
        <div className="grid grid-cols-2 gap-2">
            <Field label={_("Posting date")}><DualDate date={je.posting_date} stacked /></Field>
            <Field label={_("Mode of payment")}>{je.mode_of_payment ?? <span className="text-muted-foreground">{_("Not set")}</span>}</Field>
            {je.cheque_no && <Field label={_("Reference no")} className="col-span-2"><span className="break-all">{je.cheque_no}</span></Field>}
        </div>
        {je.user_remark && <p className="text-xs whitespace-pre-line">{je.user_remark}</p>}
        <div className="flex flex-col">
            {je.accounts.map((a, i) => <div key={i} className="flex justify-between gap-3 border-t py-1 text-xs">
                <div className="min-w-0">
                    <div className="truncate" title={a.account}>{a.debit ? _("Dr") : _("Cr")} {a.account}</div>
                    {a.party && <div className="text-[11px] text-muted-foreground"><PeekLink doctype="Party" partyType={a.party_type} name={a.party} /></div>}
                    {a.reference_name && <div className="text-[11px] text-muted-foreground">{_(a.reference_type ?? '')} <PeekLink doctype={a.reference_type ?? ''} name={a.reference_name} className="font-mono" /></div>}
                </div>
                <span className="shrink-0">{formatCurrency(a.debit || a.credit)}</span>
            </div>)}
        </div>
    </>
}

const MatchCard = ({ match, showAllocated, currency }: { match: PeekMatch, showAllocated: boolean, currency: string }) => {
    const v = match.voucher as PeekVoucher
    if (v.no_access) return <NoAccess doctype={match.payment_document} name={match.payment_entry} />
    const label = v.doctype === 'Payment Entry' ? `${_("Payment Entry")} · ${_((v as PeekPaymentEntry).payment_type)}` :
        v.doctype === 'Journal Entry' ? `${_("Journal Entry")} · ${_((v as PeekJournalEntry).voucher_type)}` : _(v.doctype)
    return <Card>
        <div className="flex items-start justify-between gap-2">
            <PeekLink doctype={match.payment_document} name={match.payment_entry} className="font-mono text-xs" />
            <Badge variant='secondary' className="text-[11px]">{label}</Badge>
        </div>
        {v.doctype === 'Payment Entry' && <PaymentEntryBody pe={v as PeekPaymentEntry} compact />}
        {v.doctype === 'Journal Entry' && <JournalEntryBody je={v as PeekJournalEntry} />}
        {(v.doctype === 'Sales Invoice' || v.doctype === 'Purchase Invoice') && <InvoiceCard invoice={v as PeekInvoice} />}
        {showAllocated && <span className="text-[11px] text-muted-foreground">{_("Allocated to this bank line: {0}", [formatCurrency(match.allocated_amount, currency) ?? ''])}</span>}
    </Card>
}

/* ---------- Ledger and files ---------- */

const LedgerLines = ({ entries, currency }: { entries: PeekGLEntry[], currency?: string }) => {
    const totals = entries.reduce((acc, e) => ({ debit: acc.debit + (e.debit ?? 0), credit: acc.credit + (e.credit ?? 0) }), { debit: 0, credit: 0 })
    if (!entries.length) return <span className="text-xs text-muted-foreground">{_("No ledger postings. The voucher may be a draft or cancelled.")}</span>
    return <div className="flex flex-col">
        {entries.map((e, i) => <div key={i} className="flex justify-between gap-3 border-t py-1.5 text-xs">
            <div className="min-w-0">
                <div className="truncate" title={e.account}>{e.account}</div>
                {e.party && <div className="text-[11px] text-muted-foreground"><PeekLink doctype="Party" partyType={e.party_type} name={e.party} /></div>}
                {e.against_voucher && <div className="text-[11px] text-muted-foreground">{_("against")} <PeekLink doctype={e.against_voucher_type ?? ''} name={e.against_voucher} className="font-mono" /></div>}
            </div>
            <div className="text-right shrink-0 font-mono">
                {e.debit ? <span>{_("Dr")} {formatCurrency(e.debit, currency)}</span> : <span>{_("Cr")} {formatCurrency(e.credit, currency)}</span>}
            </div>
        </div>)}
        <div className="flex justify-between border-t pt-1.5 text-[11px] text-muted-foreground">
            <span>{_("Total")}</span>
            <span className="font-mono">{_("Dr")} {formatCurrency(totals.debit, currency)} · {_("Cr")} {formatCurrency(totals.credit, currency)}</span>
        </div>
    </div>
}

const isPdf = (f: PeekFile) => /\.pdf$/i.test(f.file_url ?? f.file_name ?? '')
const isImage = (f: PeekFile) => /\.(png|jpe?g|gif|webp|svg)$/i.test(f.file_url ?? f.file_name ?? '')

const FilesList = ({ files }: { files: PeekFile[] }) => {
    const [previewing, setPreviewing] = useState<string | null>(files.length === 1 && (isPdf(files[0]) || isImage(files[0])) ? files[0].name : null)

    if (!files.length) return <span className="text-xs text-muted-foreground">{_("No files attached to these documents.")}</span>

    const preview = files.find(f => f.name === previewing)

    return <div className="flex flex-col gap-2">
        <div className="flex flex-col">
            {files.map(f => <div key={f.name} className={cn("flex items-center justify-between gap-2 border-t py-1.5 text-xs", previewing === f.name && "bg-muted/60 -mx-1 px-1 rounded")}>
                <button type="button" className="flex items-center gap-1.5 min-w-0 text-left hover:underline"
                    onClick={() => setPreviewing(p => p === f.name ? null : f.name)}>
                    {isImage(f) ? <ImageIcon className="size-3.5 shrink-0" /> : <FileText className="size-3.5 shrink-0" />}
                    <span className="truncate" title={f.file_name}>{f.file_name}</span>
                </button>
                <div className="flex items-center gap-2 shrink-0">
                    <span className="text-[11px] text-muted-foreground font-mono">{shortVoucherName(f.attached_to_name)}</span>
                    <a href={f.file_url} target="_blank" rel="noreferrer" aria-label={_("Open {0}", [f.file_name])} className="text-muted-foreground hover:text-foreground"><Download className="size-3.5" /></a>
                </div>
            </div>)}
        </div>
        {preview && (isPdf(preview) ?
            <iframe src={preview.file_url} title={preview.file_name} className="w-full h-[520px] rounded border bg-white" /> :
            isImage(preview) ? <img src={preview.file_url} alt={preview.file_name} className="w-full rounded border" /> :
                <span className="text-xs text-muted-foreground">{_("This file can't be previewed here. Use the download button.")}</span>)}
    </div>
}

/* ---------- Views ---------- */

const BankTransactionPeek = ({ doc }: { doc: PeekBankTransaction }) => {
    const tabs: PeekTab[] = ['Details', 'Comments', 'Ledger', 'Files']
    const tab = useActiveTab(tabs)
    const { data: review } = useComments(doc.name)
    const isDeposit = doc.deposit > 0
    const amount = isDeposit ? doc.deposit : doc.withdrawal

    return <div className="flex flex-col gap-2">
        <div>
            <div className="text-[11px] text-muted-foreground">{isDeposit ? _("Deposit") : _("Withdrawal")} · {doc.bank_account}</div>
            <div className={cn("text-xl font-semibold", isDeposit && "text-green-600 dark:text-green-500")}>{formatCurrency(amount, doc.currency)}</div>
            <DualDate date={doc.date} />
            {doc.description && <p className="text-xs text-muted-foreground break-words mt-1">{doc.description}</p>}
            {doc.reference_number && <p className="text-[11px] text-muted-foreground break-all">{_("Bank reference")}: {doc.reference_number}</p>}
        </div>
        <ReviewTags bankTransaction={doc.name} />
        <PeekTabs tabs={tabs} counts={{ Files: doc.files.length, Comments: review?.message.comments.length }} />
        {tab === 'Details' && <>
            {doc.matches.length === 0 ? <div className="rounded-md border border-dashed p-3 text-xs flex items-center gap-2">
                <XCircle className="size-4 text-destructive shrink-0" />
                {_("Not reconciled yet. Match it in the Match and Reconcile tab.")}
            </div> : <>
                <span className="text-[11px] text-muted-foreground flex items-center gap-1">
                    <CheckCircle2 className={cn("size-3.5", doc.unallocated_amount > 0 ? "text-yellow-500" : "text-green-600")} />
                    {doc.matches.length === 1 ? _("Reconciled with") : _("Reconciled with {0} entries", [String(doc.matches.length)])}
                    {doc.unallocated_amount > 0 && ` · ${_("{0} still unallocated", [formatCurrency(doc.unallocated_amount, doc.currency) ?? ''])}`}
                </span>
                {doc.matches.map(m => <MatchCard key={`${m.payment_document}-${m.payment_entry}`} match={m} showAllocated={doc.matches.length > 1} currency={doc.currency} />)}
            </>}
            <UndoSection doc={doc} />
        </>}
        {tab === 'Ledger' && <div className="flex flex-col gap-2">
            <span className="text-[11px] text-muted-foreground">{_("General ledger postings of the matched vouchers")}</span>
            {doc.matches.length === 0 && <span className="text-xs text-muted-foreground">{_("Nothing matched yet.")}</span>}
            {doc.matches.map(m => <Card key={`${m.payment_document}-${m.payment_entry}`}>
                <PeekLink doctype={m.payment_document} name={m.payment_entry} className="font-mono text-xs" />
                <LedgerLines entries={m.gl_entries} currency={doc.currency} />
            </Card>)}
        </div>}
        {tab === 'Comments' && <CommentsPanel bankTransaction={doc.name} />}
        {tab === 'Files' && <FilesList files={doc.files} />}
    </div>
}

/** Undo moved here from the table row: say what will happen first, then offer to match again */
const UndoSection = ({ doc }: { doc: PeekBankTransaction }) => {
    const [confirming, setConfirming] = useState(false)
    const [undone, setUndone] = useState<PeekMatch[]>([])
    const { mutate } = useSWRConfig()
    const bankAccount = useAtomValue(selectedBankAccountAtom)
    const { call: unreconcile, loading: undoing, error: undoError } = useFrappePostCall('mint.apis.bank_reconciliation.unreconcile_transaction')
    const { call: reconcile, loading: rematching, error: rematchError } = useFrappePostCall('mint.apis.bank_reconciliation.reconcile_vouchers')

    const refresh = () => mutate((key) => typeof key === 'string' && (key.startsWith('bank-reconciliation-') || key.startsWith('mint-peek-')))

    const willCancel = doc.matches.filter(m => m.reconciliation_type === 'Voucher Created')
    const canRematch = useMemo(() => undone.filter(m => m.reconciliation_type !== 'Voucher Created'), [undone])
    const belongsHere = !bankAccount || bankAccount.name === doc.bank_account

    const onUndo = () => {
        const previous = doc.matches
        unreconcile({ transaction_name: doc.name }).then(() => {
            setUndone(previous)
            setConfirming(false)
            refresh()
            toast.success(_("Transaction Unreconciled"))
        })
    }

    const onRematch = () => {
        reconcile({
            bank_transaction_name: doc.name,
            vouchers: JSON.stringify(canRematch.map(m => ({ payment_doctype: m.payment_document, payment_name: m.payment_entry })))
        }).then(() => {
            setUndone([])
            refresh()
            toast.success(_("Matched again"))
        })
    }

    if (doc.matches.length === 0) {
        if (!canRematch.length) return null
        return <div className="flex flex-col gap-1">
            {rematchError && <ErrorBanner error={rematchError} />}
            <Button size='sm' variant='outline' className="w-fit" onClick={onRematch} disabled={rematching}>
                <RotateCcw />
                {_("Match again with {0}", [canRematch.map(m => shortVoucherName(m.payment_entry)).join(' + ')])}
            </Button>
        </div>
    }

    if (!belongsHere) return null

    if (!confirming) return <Button size='sm' variant='outline' className="w-fit text-destructive hover:text-destructive" onClick={() => setConfirming(true)}>
        <Undo2 />{_("Undo reconciliation")}
    </Button>

    return <div className="rounded-md border border-destructive/40 p-2.5 flex flex-col gap-2">
        <span className="font-medium">{_("Undo this reconciliation?")}</span>
        <div className="flex flex-col">
            {doc.matches.map(m => <div key={m.payment_entry} className="flex justify-between gap-2 text-xs border-t py-1">
                <span className="font-mono">{m.payment_entry}</span>
                <span className={cn("text-[11px] text-right", m.reconciliation_type === 'Voucher Created' ? "text-destructive" : "text-muted-foreground")}>
                    {m.reconciliation_type === 'Voucher Created' ? _("Created in Mint · will be cancelled") : _("Matched · link removed, voucher stays")}
                </span>
            </div>)}
        </div>
        <span className="text-[11px] text-muted-foreground">
            {willCancel.length ? _("Cancelled vouchers can't be matched again; you'd create them again.") : _("The bank line goes back to Not reconciled. You can match it again right here.")}
        </span>
        {undoError && <ErrorBanner error={undoError} />}
        <div className="flex gap-2">
            <Button size='sm' variant='destructive' onClick={onUndo} disabled={undoing}>{_("Undo")}</Button>
            <Button size='sm' variant='outline' onClick={() => setConfirming(false)} disabled={undoing}>{_("Keep")}</Button>
        </div>
    </div>
}

const PaymentEntryPeek = ({ doc }: { doc: PeekPaymentEntry }) => {
    const tabs: PeekTab[] = ['Details', 'Ledger', 'Files']
    const tab = useActiveTab(tabs)
    if (doc.no_access) return <NoAccess doctype={doc.doctype} name={doc.name} />
    return <div className="flex flex-col gap-2">
        <div className="flex items-center gap-2"><Badge variant='secondary'>{_("Payment Entry")} · {_(doc.payment_type)}</Badge>{doc.docstatus !== 1 && <DocStatus docstatus={doc.docstatus} />}</div>
        <PeekTabs tabs={tabs} counts={{ Files: doc.files?.length ?? 0 }} />
        {tab === 'Details' && <div className="flex flex-col gap-2"><PaymentEntryBody pe={doc} /></div>}
        {tab === 'Ledger' && <LedgerLines entries={doc.gl_entries ?? []} currency={doc.currency} />}
        {tab === 'Files' && <FilesList files={doc.files ?? []} />}
    </div>
}

const JournalEntryPeek = ({ doc }: { doc: PeekJournalEntry }) => {
    const tabs: PeekTab[] = ['Details', 'Ledger', 'Files']
    const tab = useActiveTab(tabs)
    if (doc.no_access) return <NoAccess doctype={doc.doctype} name={doc.name} />
    return <div className="flex flex-col gap-2">
        <div className="flex items-center gap-2"><Badge variant='secondary'>{_("Journal Entry")} · {_(doc.voucher_type)}</Badge>{doc.docstatus !== 1 && <DocStatus docstatus={doc.docstatus} />}</div>
        <PeekTabs tabs={tabs} counts={{ Files: doc.files?.length ?? 0 }} />
        {tab === 'Details' && <div className="flex flex-col gap-2"><JournalEntryBody je={doc} /></div>}
        {tab === 'Ledger' && <LedgerLines entries={doc.gl_entries ?? []} />}
        {tab === 'Files' && <FilesList files={doc.files ?? []} />}
    </div>
}

const InvoicePeek = ({ doc }: { doc: PeekInvoice }) => {
    const tabs: PeekTab[] = ['Details', 'Ledger', 'Files']
    const tab = useActiveTab(tabs)
    if (doc.no_access) return <NoAccess doctype={doc.doctype} name={doc.name} />
    const isSales = doc.doctype === 'Sales Invoice'
    return <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-2">
            <Badge variant='secondary'>{_(doc.doctype)}{doc.is_return ? ` · ${_("Return")}` : ''}</Badge>
            <StatusText status={doc.docstatus === 2 ? 'Cancelled' : doc.status} />
        </div>
        <div>
            <PeekLink doctype="Party" partyType={doc.party_type} name={doc.party} label={doc.party_name} className="text-base font-medium">{doc.party_name}</PeekLink>
            <div className="text-[11px] text-muted-foreground">{isSales ? _("Customer") : _("Supplier")}{doc.bill_no ? ` · ${_("bill no {0}", [doc.bill_no])}` : ''}</div>
        </div>
        <PeekTabs tabs={tabs} counts={{ Files: doc.files?.length ?? 0 }} />
        {tab === 'Details' && <div className="flex flex-col gap-2">
            <div className="grid grid-cols-2 gap-2">
                <Field label={_("Invoice date")}><DualDate date={doc.posting_date} stacked /></Field>
                <Field label={_("Due date")}>{doc.due_date ? <DualDate date={doc.due_date} stacked /> : '—'}</Field>
                <Field label={_("Grand total")}><span className="font-medium">{formatCurrency(doc.grand_total, doc.currency)}</span></Field>
                <Field label={_("Outstanding")}>{formatCurrency(doc.outstanding_amount, doc.currency)}</Field>
            </div>
            <RoundingNote invoice={doc} />
            <ItemsList invoice={doc} defaultOpen />
            <div className="flex flex-col gap-1">
                <span className="text-[11px] text-muted-foreground">{_("Payments")}</span>
                {!doc.payments?.length && <span className="text-xs text-muted-foreground">{_("No payments yet")}</span>}
                {doc.payments?.map(p => <div key={`${p.doctype}-${p.name}`} className="flex justify-between gap-2 border-t py-1.5 text-xs">
                    <div className="flex flex-col">
                        <PeekLink doctype={p.doctype} name={p.name} className="font-mono" />
                        <span className="text-[11px] text-muted-foreground">{p.mode_of_payment ?? (p.doctype === 'Journal Entry' ? _("Journal entry") : _("Mode not set"))}</span>
                        <PaidGap invoiceDate={doc.posting_date} paymentDate={p.posting_date} />
                    </div>
                    <div className="text-right">
                        <div>{formatCurrency(p.allocated_amount, doc.currency)}</div>
                        <DualDate date={p.posting_date} stacked className="items-end" />
                    </div>
                </div>)}
            </div>
        </div>}
        {tab === 'Ledger' && <LedgerLines entries={doc.gl_entries ?? []} currency={doc.currency} />}
        {tab === 'Files' && <FilesList files={doc.files ?? []} />}
    </div>
}

const PartyPeek = ({ doc }: { doc: PeekParty }) => {
    const isCustomer = doc.party_type === 'Customer'
    const balance = doc.balance ?? 0
    // Customers: a positive balance means they owe us. Suppliers: a negative balance means we owe them.
    const balanceText = Math.abs(balance) < 0.005 ? _("Settled") :
        isCustomer ? (balance > 0 ? _("They owe us") : _("We owe them (advance)")) :
            (balance < 0 ? _("We owe them") : _("They owe us (advance)"))
    return <div className="flex flex-col gap-3">
        <div>
            <div className="text-base font-medium">{doc.party_name}</div>
            <Badge variant='secondary' className="mt-1">{_(doc.party_type)}</Badge>
        </div>
        <div className="grid grid-cols-2 gap-2">
            <div className="rounded-md bg-muted p-2">
                <div className="text-[11px] text-muted-foreground">{_("Balance")}</div>
                <div className="text-base font-semibold">{doc.balance === null || doc.balance === undefined ? '—' : formatCurrency(Math.abs(balance))}</div>
                <div className="text-[11px] text-muted-foreground">{balanceText}</div>
            </div>
            <div className="rounded-md bg-muted p-2">
                <div className="text-[11px] text-muted-foreground">{_("Open invoices")}</div>
                <div className="text-base font-semibold">{doc.open_invoice_count}</div>
                <div className="text-[11px] text-muted-foreground">{_("of {0} invoices", [String(doc.invoice_count)])}</div>
            </div>
        </div>
        {balance > 0 && balance < 0.01 && <span className="text-[11px] text-amber-600 dark:text-amber-400">{_("Only a rounding leftover is open.")}</span>}
        <div className="flex flex-col">
            <span className="text-[11px] text-muted-foreground mb-1">
                {doc.open_invoice_count > doc.open_invoices.length ? _("Open invoices · oldest {0}", [String(doc.open_invoices.length)]) : _("Open invoices")}
            </span>
            {!doc.open_invoices.length && <span className="text-xs text-muted-foreground">{_("None")}</span>}
            {doc.open_invoices.map(inv => <div key={inv.name} className="flex justify-between gap-2 border-t py-1.5 text-xs">
                <div className="flex flex-col">
                    <PeekLink doctype={doc.invoice_doctype} name={inv.name} className="font-mono" />
                    <DualDate date={inv.posting_date} />
                </div>
                <div className="text-right shrink-0">
                    <div className="font-medium">{formatCurrency(inv.outstanding_amount)}</div>
                    <div className="text-[11px] text-muted-foreground">{_("of {0}", [formatCurrency(inv.grand_total) ?? ''])}</div>
                </div>
            </div>)}
        </div>
        <div className="flex flex-col">
            <span className="text-[11px] text-muted-foreground mb-1">{_("Last 5 payments")}</span>
            {!doc.payments.length && <span className="text-xs text-muted-foreground">{_("None")}</span>}
            {doc.payments.map(p => <div key={p.name} className="flex justify-between gap-2 border-t py-1.5 text-xs">
                <div className="flex flex-col">
                    <PeekLink doctype="Payment Entry" name={p.name} className="font-mono" />
                    <span className="text-[11px] text-muted-foreground">{p.mode_of_payment ?? _("Mode not set")}</span>
                </div>
                <div className="text-right shrink-0">
                    <div className="font-medium">{formatCurrency(p.payment_type === 'Receive' ? p.received_amount : p.paid_amount)}</div>
                    <DualDate date={p.posting_date} stacked className="items-end" />
                </div>
            </div>)}
        </div>
    </div>
}

const DocStatus = ({ docstatus }: { docstatus: number }) => {
    if (docstatus === 0) return <Badge variant='outline'>{_("Draft")}</Badge>
    if (docstatus === 2) return <Badge variant='destructive'>{_("Cancelled")}</Badge>
    return null
}

export default PeekDrawer
