import { useAtomValue, useSetAtom } from "jotai"
import { MissingFiltersBanner } from "./MissingFiltersBanner"
import { bankRecDateAtom, bankRecTransactionSortOrder, selectedBankAccountAtom } from "./bankRecAtoms"
import { Paragraph } from "@/components/ui/typography"
import { formatDate } from "@/lib/date"
import DualDate from "@/components/common/DualDate"
import { Table, TableBody, TableCell, TableFooter, TableHead, TableRow } from "@/components/ui/table"
import { formatCurrency } from "@/lib/numbers"
import { getCompanyCurrency } from "@/lib/company"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { ArrowDownRight, ArrowUpRight, CheckCircle2, ChevronDown, DollarSign, ExternalLink, ImportIcon, ListIcon, MessageSquare, Search, XCircle } from "lucide-react"
import ErrorBanner from "@/components/ui/error-banner"
import { Badge } from "@/components/ui/badge"
import { sortTransactionsByDate, useGetBankTransactions } from "./utils"
import TransactionSortButton from "./TransactionSortButton"
import ExportStatementButton from "./ExportStatementButton"
import { BankTransaction } from "@/types/Accounts/BankTransaction"
import { Button } from "@/components/ui/button"
import _ from "@/lib/translate"
import { Input } from "@/components/ui/input"
import AmountFilterInput from "./AmountFilterInput"
import HighlightMatch from "@/components/common/HighlightMatch"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { cn } from "@/lib/utils"
import { useDebounceValue } from "usehooks-ts"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { Link } from "react-router"
import { TableComponents, TableVirtuoso, TableVirtuosoHandle } from "react-virtuoso"
import PeekLink from "../Peek/PeekLink"
import { isDialogOpen, isTypingTarget, MatchedSummaryEntry, peekTabAtom, shortVoucherName, useGetMatchedSummary, usePeek } from "../Peek/peek"
import { CommentCountButton, NO_TAGS, RowTags, TagFilterBar, useReviewSummary } from "../Peek/review"

interface RowContext {
    selected?: string,
    onRowClick: (transaction: BankTransaction) => void,
}

/** Table row that highlights the keyboard selection and opens the drawer on click */
const SelectableRow: TableComponents<BankTransaction, RowContext>['TableRow'] = ({ item, context, ...props }) => {
    return <TableRow {...props}
        data-state={context?.selected === item.name ? 'selected' : undefined}
        className="cursor-pointer data-[state=selected]:bg-primary/5"
        onClick={(e) => {
            // Links and buttons inside the row do their own thing
            if ((e.target as HTMLElement).closest('a,button')) return
            context?.onRowClick(item)
        }} />
}

/** "PAY-09781 → SI-01856" links for one bank line */
const MatchedToCell = ({ entry }: { entry?: MatchedSummaryEntry }) => {
    if (!entry?.matches.length) return <span className="text-muted-foreground">—</span>
    // Voucher on the first line, its invoices under it, so the column stays narrow
    return <div className="flex flex-col gap-1 font-mono text-xs leading-tight">
        {entry.matches.map(m => <div key={m.name} className="flex flex-col">
            <PeekLink doctype={m.doctype} name={m.name} className="w-fit">{shortVoucherName(m.name)}</PeekLink>
            {m.invoices.length > 0 && <span className="whitespace-nowrap text-muted-foreground">
                {'→ '}
                <PeekLink doctype={m.invoices[0].doctype} name={m.invoices[0].name} className="text-foreground">{shortVoucherName(m.invoices[0].name)}</PeekLink>
                {m.invoices.length > 1 && <span title={m.invoices.slice(1).map(i => i.name).join(', ')}> +{m.invoices.length - 1}</span>}
            </span>}
        </div>)}
    </div>
}

const BankTransactions = () => {
    const selectedBank = useAtomValue(selectedBankAccountAtom)
    const dates = useAtomValue(bankRecDateAtom)

    if (!selectedBank || !dates) {
        return <MissingFiltersBanner text={_("Please select a bank and set the date range")} />
    }

    return <>
        <BankTransactionListView />
    </>
}

const BankTransactionListView = () => {

    const { data, error } = useGetBankTransactions()

    const bankAccount = useAtomValue(selectedBankAccountAtom)
    const dates = useAtomValue(bankRecDateAtom)

    const formattedFromDate = formatDate(dates.fromDate)
    const formattedToDate = formatDate(dates.toDate)

    const { data: matchedSummary } = useGetMatchedSummary()
    const summary = matchedSummary?.message

    const { current: peeked, isOpen: drawerOpen, openRoot } = usePeek()
    const setPeekTab = useSetAtom(peekTabAtom)

    const { data: reviewData } = useReviewSummary()
    const review = reviewData?.message
    const [tagFilter, setTagFilter] = useState<string[]>([])
    const [onlyCommented, setOnlyCommented] = useState(false)

    const [search, setSearch] = useDebounceValue('', 250)
    const [amountFilter, setAmountFilter] = useState<{ value: number, stringValue?: string | number }>({ value: 0, stringValue: '0.00' })
    const [typeFilter, setTypeFilter] = useState('All')
    const [status, setStatus] = useState<'Reconciled' | 'Unreconciled' | 'All' | 'Partially Reconciled'>('All')
    const sortOrder = useAtomValue(bankRecTransactionSortOrder)

    const onSearchChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        setSearch(e.target.value)
    }

    const filteredResults = useMemo(() => {
        if (!data) {
            return []
        }

        const filtered = data.message.filter((transaction) => {

            if (search) {
                const s = search.toLowerCase()
                const entry = summary?.[transaction.name]
                const haystack = [
                    ...(review?.[transaction.name]?.tags ?? []),
                    transaction.description,
                    transaction.reference_number,
                    entry?.party_name,
                    entry?.party,
                    ...(entry?.matches.flatMap(m => [m.name, ...m.invoices.map(i => i.name)]) ?? [])
                ].filter(Boolean).join(' ').toLowerCase()
                if (!haystack.includes(s)) {
                    return false
                }
            }

            if (typeFilter !== 'All') {
                if (typeFilter === 'Debits' && transaction.deposit && transaction.deposit > 0) {
                    return false
                }
                if (typeFilter === 'Credits' && transaction.withdrawal && transaction.withdrawal > 0) {
                    return false
                }
            }
            if (status !== 'All') {
                if (status === 'Reconciled' && transaction.status !== 'Reconciled') {
                    return false
                }
                if (status === 'Unreconciled') {
                    if (transaction.status === 'Reconciled') {
                        return false
                    }
                    // Filter out partially reconciled transactions
                    if (transaction.allocated_amount && transaction.allocated_amount > 0 && transaction.unallocated_amount !== 0) {
                        return false
                    }
                }
                if (status === 'Partially Reconciled') {

                    if (transaction.status === 'Reconciled') {
                        return false
                    }
                    if ((transaction.allocated_amount ?? 0) === 0) {
                        return false
                    }
                }

            }

            if (tagFilter.length) {
                const tags = review?.[transaction.name]?.tags ?? []
                const hit = tagFilter.some(t => t === NO_TAGS ? tags.length === 0 : tags.includes(t))
                if (!hit) {
                    return false
                }
            }

            if (onlyCommented && !review?.[transaction.name]?.comment_count) {
                return false
            }

            if (amountFilter.value > 0 && transaction.withdrawal !== amountFilter.value && transaction.deposit !== amountFilter.value) {
                return false
            }

            return true
        })

        return sortTransactionsByDate(filtered, sortOrder)
    }, [data, search, amountFilter, typeFilter, status, sortOrder, summary, review, tagFilter, onlyCommented])

    /** Keyboard: up/down move, Enter opens, / jumps to search. Esc is handled by the drawer. */
    const [selectedIndex, setSelectedIndex] = useState(-1)
    const virtuosoRef = useRef<TableVirtuosoHandle>(null)
    const searchRef = useRef<HTMLInputElement>(null)

    const openTransaction = useCallback((transaction: BankTransaction) => {
        openRoot({ doctype: 'Bank Transaction', name: transaction.name })
    }, [openRoot])

    const onRowClick = useCallback((transaction: BankTransaction) => {
        setSelectedIndex(filteredResults.findIndex(t => t.name === transaction.name))
        openTransaction(transaction)
    }, [filteredResults, openTransaction])

    const openComments = useCallback((transaction: BankTransaction) => {
        setSelectedIndex(filteredResults.findIndex(t => t.name === transaction.name))
        openTransaction(transaction)
        setPeekTab('Comments')
    }, [filteredResults, openTransaction, setPeekTab])

    useEffect(() => {
        const onKeyDown = (e: KeyboardEvent) => {
            if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || isDialogOpen()) return
            if (e.key === '/' && !isTypingTarget(e.target)) {
                e.preventDefault()
                searchRef.current?.focus()
                return
            }
            if (isTypingTarget(e.target)) return
            if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp' && e.key !== 'Enter') return
            if (!filteredResults.length) return
            if (e.key === 'Enter') {
                const row = filteredResults[selectedIndex]
                if (row) {
                    e.preventDefault()
                    openTransaction(row)
                }
                return
            }
            e.preventDefault()
            const next = Math.max(0, Math.min(filteredResults.length - 1, selectedIndex + (e.key === 'ArrowDown' ? 1 : -1)))
            setSelectedIndex(next)
            virtuosoRef.current?.scrollIntoView({ index: next, behavior: 'auto' })
            // Follow the selection when the drawer shows a bank line
            if (drawerOpen && peeked?.doctype === 'Bank Transaction') {
                openTransaction(filteredResults[next])
            }
        }
        window.addEventListener('keydown', onKeyDown)
        return () => window.removeEventListener('keydown', onKeyDown)
    }, [filteredResults, selectedIndex, drawerOpen, peeked, openTransaction])

    // The drawer's bank line wins: keep the highlight on it
    const selectedName = drawerOpen && peeked?.doctype === 'Bank Transaction' ? peeked.name : filteredResults[selectedIndex]?.name
    const compact = drawerOpen
    const currency = bankAccount?.account_currency ?? getCompanyCurrency(bankAccount?.company ?? '')

    // Totals of the rows the filters leave on screen
    const totals = useMemo(() => filteredResults.reduce((acc, row) => {
        acc.withdrawal += row.withdrawal ?? 0
        acc.deposit += row.deposit ?? 0
        acc.unallocated += row.unallocated_amount ?? 0
        return acc
    }, { withdrawal: 0, deposit: 0, unallocated: 0 }), [filteredResults])

    return <div className="space-y-4 py-2">

        <div className="flex gap-2 justify-between items-center">
            <Paragraph className="text-sm">
                <span dangerouslySetInnerHTML={{
                    __html: _("Below is a list of all bank transactions imported in the system for the bank account {0} between {1} and {2}.", [`<strong>${bankAccount?.account_name}</strong>`, `<strong>${formattedFromDate}</strong>`, `<strong>${formattedToDate}</strong>`])
                }} />
            </Paragraph>

            <Button size='sm' variant='outline' asChild>
                <Link to="/statement-importer">
                    <ImportIcon />
                    {_("Import Bank Statement")}
                </Link>
            </Button>
        </div>

        {error && <ErrorBanner error={error} />}

        {data && data.message.length > 0 && <Filters
            onSearchChange={onSearchChange}
            search={search}
            searchRef={searchRef}
            results={filteredResults}
            setAmountFilter={setAmountFilter}
            amountFilter={amountFilter}
            onTypeFilterChange={setTypeFilter}
            typeFilter={typeFilter}
            status={status}
            setStatus={setStatus}
        />}

        {data && data.message.length > 0 && <TagFilterBar
            summary={review}
            total={data.message.length}
            selected={tagFilter}
            setSelected={setTagFilter}
            onlyComments={onlyCommented}
            setOnlyComments={setOnlyCommented}
        />}

        <TableVirtuoso
            ref={virtuosoRef}
            data={filteredResults}
            context={{ selected: selectedName, onRowClick }}
            components={{
                Table: Table,
                TableBody: TableBody,
                TableRow: SelectableRow,
                TableFoot: TableFooter,
            }}
            fixedFooterContent={filteredResults.length > 0 ? () => (
                <TableRow className="bg-muted hover:bg-muted">
                    <TableCell colSpan={compact ? 4 : 5}>{_("Total ({0} entries)", [String(filteredResults.length)])}</TableCell>
                    <TableCell className="text-right">{formatCurrency(totals.withdrawal, currency)}</TableCell>
                    <TableCell className="text-right">{formatCurrency(totals.deposit, currency)}</TableCell>
                    <TableCell className="text-right">{formatCurrency(totals.unallocated, currency)}</TableCell>
                    <TableCell colSpan={compact ? 3 : 4} />
                </TableRow>
            ) : undefined}
            fixedHeaderContent={() => (
                <TableRow>
                    <TableHead>{_("Date")}</TableHead>
                    <TableHead>{_("Description")}</TableHead>
                    <TableHead>{_("Party")}</TableHead>
                    <TableHead>{_("Matched to")}</TableHead>
                    {!compact && <TableHead>{_("Reference #")}</TableHead>}
                    <TableHead className="text-right">{_("Withdrawal")}</TableHead>
                    <TableHead className="text-right">{_("Deposit")}</TableHead>
                    <TableHead className="text-right">{_("Unallocated")}</TableHead>
                    {!compact && <TableHead>{_("Type")}</TableHead>}
                    <TableHead className="w-10" title={_("Comments")}><MessageSquare className="size-4" /></TableHead>
                    <TableHead>{_("Status")}</TableHead>
                    <TableHead>{_("Actions")}</TableHead>
                </TableRow>
            )}
            itemContent={(_index, row) => (
                <>
                    <TableCell><DualDate date={row.date} stacked /></TableCell>
                    <TableCell className="min-w-[240px] max-w-[360px] whitespace-normal"><span className="line-clamp-3 break-words" title={row.description}><HighlightMatch text={row.description} search={search} /></span><RowTags tags={review?.[row.name]?.tags} /></TableCell>
                    <TableCell className="max-w-[180px] whitespace-normal">
                        {summary?.[row.name]?.party ?
                            <PeekLink doctype="Party" partyType={summary[row.name].party_type} name={summary[row.name].party as string} label={summary[row.name].party_name ?? undefined} className="line-clamp-2 break-words">
                                <HighlightMatch text={summary[row.name].party_name ?? summary[row.name].party ?? ''} search={search} />
                            </PeekLink> :
                            row.party ? <span className="line-clamp-2">{row.party}</span> : <span className="text-muted-foreground">—</span>}
                    </TableCell>
                    <TableCell className="w-[110px]"><MatchedToCell entry={summary?.[row.name]} /></TableCell>
                    {!compact && <TableCell className="max-w-[120px] whitespace-normal">
                        <span className="line-clamp-2 break-all font-mono text-xs" title={row.reference_number ?? ''}>{row.reference_number}</span>
                    </TableCell>}
                    <TableCell className="text-right">{formatCurrency(row.withdrawal, bankAccount?.account_currency ?? getCompanyCurrency(bankAccount?.company ?? ''))}</TableCell>
                    <TableCell className="text-right">{formatCurrency(row.deposit, bankAccount?.account_currency ?? getCompanyCurrency(bankAccount?.company ?? ''))}</TableCell>
                    <TableCell className="text-right">{formatCurrency(row.unallocated_amount, bankAccount?.account_currency ?? getCompanyCurrency(bankAccount?.company ?? ''))}</TableCell>
                    {!compact && <TableCell>{row.transaction_type ? <Badge variant={'outline'}>{row.transaction_type}</Badge> : null}</TableCell>}
                    <TableCell className="px-1"><CommentCountButton count={review?.[row.name]?.comment_count ?? 0} onClick={() => openComments(row)} /></TableCell>
                    <TableCell>
                        <button type="button" onClick={() => onRowClick(row)} title={_("Show what this line is reconciled with")} className="cursor-pointer rounded-md hover:bg-muted">
                        {(!row.allocated_amount || (row.allocated_amount && row.allocated_amount === 0)) ?
                            <div className="bg-transparent border border-border flex items-center justify-center gap-1.5 px-2 py-1 text-xs w-fit rounded-md">
                                <XCircle className="-mt-px text-destructive" size={14} />
                                {_("Not Reconciled")}</div> :
                            (row.allocated_amount && row.allocated_amount > 0 && row.unallocated_amount !== 0) ?
                                <div className="bg-transparent border border-border flex items-center gap-1.5 px-2 py-1 text-xs w-fit rounded-md">
                                    <CheckCircle2 size={14} className="-mt-px text-yellow-500 dark:text-yellow-400" />
                                    {_("Partially Reconciled")}</div> :
                                <div className="bg-transparent border border-border flex items-center gap-1.5 px-2 py-1 text-xs w-fit rounded-md">
                                    <CheckCircle2 size={14} className="-mt-px text-green-600 dark:text-green-500" />
                                    {_("Reconciled")}</div>}
                        </button>
                    </TableCell>
                    <TableCell>
                        <div className="flex gap-2">
                            <div>
                                <Button variant='link' size='sm' asChild>
                                    <a
                                        href={`/app/bank-transaction/${row.name}`}
                                        target="_blank"
                                        className="underline underline-offset-4"
                                    >{_("View")} <ExternalLink />
                                    </a>
                                </Button>
                            </div>
                        </div>
                    </TableCell>
                </>
            )}
            style={{ minHeight: 'calc(100vh - 200px)' }}
            totalCount={filteredResults?.length}
        />

        {filteredResults.length === 0 &&
            <Alert variant='default'>
                <DollarSign />
                <AlertTitle>{_("No transactions found")}</AlertTitle>
                <AlertDescription>
                    {_("There are no transactions in the system for the selected bank account and dates that match the filters.")}
                </AlertDescription>
            </Alert>
        }


    </div>
}

interface FilterProps {
    onSearchChange: (e: React.ChangeEvent<HTMLInputElement>) => void
    search: string
    searchRef?: React.Ref<HTMLInputElement>
    results: BankTransaction[]
    setAmountFilter: (value: { value: number, stringValue?: string | number }) => void
    amountFilter: { value: number, stringValue?: string | number }
    onTypeFilterChange: (type: string) => void
    typeFilter: string
    status: 'Reconciled' | 'Unreconciled' | 'All' | 'Partially Reconciled'
    setStatus: (status: 'Reconciled' | 'Unreconciled' | 'All' | 'Partially Reconciled') => void
}


const Filters = ({
    onSearchChange,
    search,
    searchRef,
    results,
    setAmountFilter,
    amountFilter,
    onTypeFilterChange,
    typeFilter,
    status,
    setStatus,

}: FilterProps) => {
    const bankAccount = useAtomValue(selectedBankAccountAtom)

    const currency = bankAccount?.account_currency ?? getCompanyCurrency(bankAccount?.company ?? '')

    return <div className="flex py-2 w-full gap-2">
        <label className="sr-only">{_("Search transactions")}</label>
        <div className={cn("flex items-center gap-2 w-full rounded-md dark:bg-input/30 border-input border bg-transparent px-2 text-base shadow-xs transition-[color,box-shadow] outline-none",
            "focus-within:border-ring focus-within:ring-ring/50 focus-within:ring-[3px]",
            "aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40 aria-invalid:border-destructive"
        )}>
            <Search className="w-5 h-5 text-muted-foreground" />
            <Input ref={searchRef} placeholder={_("Search description, party or voucher  ( / )")} type='search' onChange={onSearchChange} defaultValue={search}
                onKeyDown={(e) => { if (e.key === 'Escape') (e.target as HTMLInputElement).blur() }}
                className="border-none px-0 shadow-none focus-visible:ring-0 focus-visible:ring-offset-0" />
            <div>
                <span className="text-sm text-muted-foreground text-nowrap whitespace-nowrap">{results?.length} {_(results?.length === 1 ? "result" : "results")}</span>
            </div>
        </div>
        <div className="w-[25%]">
            <AmountFilterInput currency={currency} amountFilter={amountFilter} setAmountFilter={setAmountFilter} />
        </div>
        <div className="w-[25%]">
            <DropdownMenu>
                <DropdownMenuTrigger asChild>
                    <Button variant="outline" className="min-w-32 w-full h-9 text-left justify-between">
                        <div className="flex gap-2 items-center">
                            {typeFilter === 'All' ? <DollarSign className="w-4 h-4 text-muted-foreground" /> : typeFilter === 'Debits' ? <ArrowUpRight className="w-4 h-4 text-destructive" /> : <ArrowDownRight className="w-4 h-4 text-green-600" />}
                            {_(typeFilter)}
                        </div>
                        <ChevronDown className="w-4 h-4" />
                    </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent>
                    <DropdownMenuItem onClick={() => onTypeFilterChange('All')}><DollarSign /> {_("All")}</DropdownMenuItem>
                    <DropdownMenuItem onClick={() => onTypeFilterChange('Debits')}><ArrowUpRight className="text-destructive" /> {_("Debits")}</DropdownMenuItem>
                    <DropdownMenuItem onClick={() => onTypeFilterChange('Credits')}><ArrowDownRight className="text-green-600" /> {_("Credits")}</DropdownMenuItem>
                </DropdownMenuContent>
            </DropdownMenu>
        </div>
        <div className="w-[25%]">
            <DropdownMenu>
                <DropdownMenuTrigger asChild>
                    <Button variant="outline" className="min-w-32 w-full h-9 text-left justify-between">
                        <div className="flex gap-2 items-center">
                            {status === 'All' ? <ListIcon className="w-4 h-4 text-muted-foreground" /> :
                                status === 'Reconciled' ? <CheckCircle2 className="w-4 h-4 text-green-600" /> :
                                    status === 'Unreconciled' ? <XCircle className="w-4 h-4 text-destructive" /> :
                                        <CheckCircle2 className="w-4 h-4 text-yellow-500" />}
                            {_(status)}
                        </div>

                        <ChevronDown className="w-4 h-4" />
                    </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent>
                    <DropdownMenuItem onClick={() => setStatus('All')}>{<ListIcon className="w-4 h-4 text-muted-foreground" />} {_("All")}</DropdownMenuItem>
                    <DropdownMenuItem onClick={() => setStatus('Reconciled')}>{<CheckCircle2 className="w-4 h-4 text-green-600" />} {_("Reconciled")}</DropdownMenuItem>
                    <DropdownMenuItem onClick={() => setStatus('Unreconciled')}>{<XCircle className="w-4 h-4 text-destructive" />} {_("Unreconciled")}</DropdownMenuItem>
                    <DropdownMenuItem onClick={() => setStatus('Partially Reconciled')}>{<CheckCircle2 className="w-4 h-4 text-yellow-500" />} {_("Partially Reconciled")}</DropdownMenuItem>
                </DropdownMenuContent>
            </DropdownMenu>
        </div>
        <div>
            <TransactionSortButton />
        </div>
        <div>
            <ExportStatementButton
                filters={{ search, amount: amountFilter.value, type: typeFilter, status }}
                count={results?.length} />
        </div>
    </div>
}

export default BankTransactions
