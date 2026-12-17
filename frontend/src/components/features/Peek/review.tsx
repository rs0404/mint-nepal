import { useMemo, useRef, useState } from "react"
import { useAtomValue } from "jotai"
import { useFrappeGetCall, useFrappePostCall, useSWRConfig } from "frappe-react-sdk"
import dayjs from "dayjs"
import "@/lib/date"
import { MessageSquare, MessageSquarePlus, Plus, Tag as TagIcon, Trash2, X } from "lucide-react"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { Textarea } from "@/components/ui/textarea"
import { Button } from "@/components/ui/button"
import ErrorBanner from "@/components/ui/error-banner"
import { cn } from "@/lib/utils"
import _ from "@/lib/translate"
import { bankRecDateAtom, selectedBankAccountAtom } from "../BankReconciliation/bankRecAtoms"

/* ---------- Data ---------- */

export interface MintTag {
    name: string,
    color: TagColor,
    tag_group: string,
    description?: string | null,
    sort_order: number,
}

export type TagColor = 'red' | 'orange' | 'yellow' | 'green' | 'aqua' | 'blue' | 'violet' | 'magenta' | 'gray'

export interface ReviewSummaryEntry {
    tags: string[],
    comment_count: number,
}

export interface ReviewComment {
    name: string,
    content: string,
    comment_email: string,
    comment_by?: string | null,
    creation: string,
    owner: string,
    can_delete: boolean,
}

export const useMintTags = () => {
    return useFrappeGetCall<{ message: MintTag[] }>('mint.apis.review.get_mint_tags', undefined, 'mint-review-tags', {
        revalidateOnFocus: false,
        revalidateIfStale: false,
    })
}

/** name → tag, for colours */
export const useTagMap = () => {
    const { data } = useMintTags()
    return useMemo(() => Object.fromEntries((data?.message ?? []).map(t => [t.name, t])), [data])
}

export const getReviewSummaryCacheKey = (bankAccount?: string, fromDate?: string, toDate?: string) => `bank-reconciliation-review-summary-${bankAccount}-${fromDate}-${toDate}`

export const useReviewSummary = () => {
    const bankAccount = useAtomValue(selectedBankAccountAtom)
    const dates = useAtomValue(bankRecDateAtom)
    return useFrappeGetCall<{ message: Record<string, ReviewSummaryEntry> }>('mint.apis.review.get_review_summary', {
        bank_account: bankAccount?.name,
        from_date: dates.fromDate,
        to_date: dates.toDate,
    }, bankAccount ? getReviewSummaryCacheKey(bankAccount.name, dates.fromDate, dates.toDate) : null, {
        revalidateOnFocus: false
    })
}

const commentsKey = (name: string) => `mint-review-comments-${name}`

export const useComments = (bankTransaction: string) => {
    return useFrappeGetCall<{ message: { comments: ReviewComment[], tags: string[] } }>('mint.apis.review.get_comments', {
        bank_transaction: bankTransaction
    }, commentsKey(bankTransaction), { revalidateOnFocus: false })
}

/** Refresh one line's comments and tags, plus the list's tag and comment columns */
const useRefreshReview = () => {
    const { mutate } = useSWRConfig()
    return (bankTransaction: string) => mutate((key) => typeof key === 'string' && (
        key === commentsKey(bankTransaction) || key.startsWith('bank-reconciliation-review-summary-')
    ))
}

/* ---------- Tag chip ---------- */

const TAG_CLASSES: Record<TagColor, string> = {
    red: "bg-red-100 text-red-700 dark:bg-red-500/15 dark:text-red-300",
    orange: "bg-orange-100 text-orange-700 dark:bg-orange-500/15 dark:text-orange-300",
    yellow: "bg-yellow-100 text-yellow-800 dark:bg-yellow-500/15 dark:text-yellow-300",
    green: "bg-green-100 text-green-700 dark:bg-green-500/15 dark:text-green-300",
    aqua: "bg-cyan-100 text-cyan-700 dark:bg-cyan-500/15 dark:text-cyan-300",
    blue: "bg-blue-100 text-blue-700 dark:bg-blue-500/15 dark:text-blue-300",
    violet: "bg-violet-100 text-violet-700 dark:bg-violet-500/15 dark:text-violet-300",
    magenta: "bg-fuchsia-100 text-fuchsia-700 dark:bg-fuchsia-500/15 dark:text-fuchsia-300",
    gray: "bg-muted text-muted-foreground",
}

export const TagChip = ({ tag, color, className, children, onClick, title, muted }: {
    tag: string, color?: TagColor, className?: string, children?: React.ReactNode, onClick?: () => void, title?: string, muted?: boolean
}) => {
    const cls = cn("inline-flex items-center gap-1 rounded-full px-2 text-[11px] leading-[18px] whitespace-nowrap",
        muted ? "border border-border text-muted-foreground bg-transparent" : TAG_CLASSES[color ?? 'gray'],
        onClick && "cursor-pointer hover:opacity-80", className)
    if (onClick) return <button type="button" className={cls} onClick={(e) => { e.stopPropagation(); onClick() }} title={title}>{tag}{children}</button>
    return <span className={cls} title={title}>{tag}{children}</span>
}

/** Tags of a row in the list */
export const RowTags = ({ tags }: { tags?: string[] }) => {
    const tagMap = useTagMap()
    if (!tags?.length) return null
    return <div className="flex flex-wrap gap-1 mt-1">
        {tags.map(t => <TagChip key={t} tag={t} color={tagMap[t]?.color} title={tagMap[t]?.description ?? undefined} />)}
    </div>
}

/* ---------- Tags in the drawer ---------- */

export const ReviewTags = ({ bankTransaction }: { bankTransaction: string }) => {
    const { data } = useComments(bankTransaction)
    const { data: tagData } = useMintTags()
    const tagMap = useTagMap()
    const refresh = useRefreshReview()
    const { call, loading, error } = useFrappePostCall<{ message: string[] }>('mint.apis.review.set_tags')
    const [open, setOpen] = useState(false)

    const tags = data?.message.tags ?? []

    const change = (add: string[], remove: string[]) => {
        call({ bank_transaction: bankTransaction, add: JSON.stringify(add), remove: JSON.stringify(remove) })
            .then(() => refresh(bankTransaction))
    }

    const groups = useMemo(() => {
        const g: Record<string, MintTag[]> = {}
        for (const t of tagData?.message ?? []) (g[t.tag_group || 'Other'] ??= []).push(t)
        return Object.entries(g)
    }, [tagData])

    return <div className="flex flex-col gap-1">
        <div className="flex flex-wrap items-center gap-1">
            {tags.map(t => <TagChip key={t} tag={t} color={tagMap[t]?.color} title={_("Remove tag")} onClick={() => !loading && change([], [t])}>
                <X className="size-3" />
            </TagChip>)}
            <Popover open={open} onOpenChange={setOpen}>
                <PopoverTrigger asChild>
                    <button type="button" className="inline-flex items-center gap-1 rounded-full border border-dashed px-2 text-[11px] leading-[18px] text-muted-foreground hover:text-foreground hover:border-foreground">
                        {tags.length ? <Plus className="size-3" /> : <TagIcon className="size-3" />}{_("Tag")}
                    </button>
                </PopoverTrigger>
                <PopoverContent align="start" className="w-80 p-3 flex flex-col gap-2">
                    {groups.map(([group, list]) => <div key={group} className="flex flex-col gap-1">
                        <span className="text-[11px] text-muted-foreground">{_(group)}</span>
                        <div className="flex flex-wrap gap-1">
                            {list.map(t => {
                                const has = tags.includes(t.name)
                                return <TagChip key={t.name} tag={t.name} color={t.color} title={t.description ?? undefined}
                                    className={cn(has && "opacity-40")}
                                    onClick={() => { if (!loading) change(has ? [] : [t.name], has ? [t.name] : []) }} />
                            })}
                        </div>
                    </div>)}
                    <a href="/app/mint-tag" target="_blank" rel="noreferrer" className="text-[11px] text-muted-foreground hover:underline">{_("Add or recolour tags")}</a>
                </PopoverContent>
            </Popover>
        </div>
        {error && <ErrorBanner error={error} />}
    </div>
}

/* ---------- Comments ---------- */

/** Frappe stores comments as HTML; show them as plain text with line breaks */
const htmlToText = (html: string) => {
    const withBreaks = html.replace(/<br\s*\/?>/gi, '\n').replace(/<\/(p|div|li)>/gi, '\n')
    const doc = new DOMParser().parseFromString(withBreaks, 'text/html')
    return (doc.body.textContent ?? '').replace(/\n{3,}/g, '\n\n').trim()
}

const initials = (name?: string | null) => (name ?? '?').split(/\s+/).filter(Boolean).slice(0, 2).map(p => p[0]?.toUpperCase()).join('')

const QUICK_COMMENTS = ["Bill attached, please check", "Query answered", "Verified"]

export const CommentsPanel = ({ bankTransaction }: { bankTransaction: string }) => {
    const { data, error, isLoading } = useComments(bankTransaction)
    const refresh = useRefreshReview()
    const [text, setText] = useState('')
    const [inputError, setInputError] = useState('')
    const ref = useRef<HTMLTextAreaElement>(null)
    const { call: add, loading: adding, error: addError } = useFrappePostCall('mint.apis.review.add_comment')
    const { call: remove, error: removeError } = useFrappePostCall('mint.apis.review.delete_comment')
    const { call: setTags } = useFrappePostCall('mint.apis.review.set_tags')
    const tagMap = useTagMap()

    const post = (content: string) => {
        if (!content.trim()) {
            setInputError(_("Write a comment first"))
            ref.current?.focus()
            return
        }
        add({ bank_transaction: bankTransaction, content }).then(() => {
            setText('')
            // "Verified" also closes the CA's query
            if (content === 'Verified' && tagMap['CA verified']) {
                return setTags({ bank_transaction: bankTransaction, add: JSON.stringify(['CA verified']), remove: JSON.stringify(tagMap['CA query'] ? ['CA query'] : []) })
            }
        }).then(() => refresh(bankTransaction))
    }

    const comments = data?.message.comments ?? []

    return <div className="flex flex-col gap-2">
        {error && <ErrorBanner error={error} />}
        {isLoading && <span className="text-xs text-muted-foreground">{_("Loading comments...")}</span>}
        {!isLoading && !comments.length && <span className="text-xs text-muted-foreground">
            {_("No comments yet. Notes here replace pencil marks on the printed statement, and the CA sees them too.")}
        </span>}
        {comments.map(c => <div key={c.name} className="border-t pt-2 flex flex-col gap-1">
            <div className="flex items-center gap-2">
                <span className="size-6 shrink-0 rounded-full bg-primary/10 text-primary text-[10px] font-semibold flex items-center justify-center">{initials(c.comment_by ?? c.owner)}</span>
                <span className="font-medium text-xs">{c.comment_by ?? c.owner}</span>
                <span className="text-[11px] text-muted-foreground" title={dayjs(c.creation).format('YYYY-MM-DD HH:mm')}>{dayjs(c.creation).fromNow()}</span>
                {c.can_delete && <button type="button" className="ml-auto text-muted-foreground hover:text-destructive" aria-label={_("Delete comment")}
                    onClick={() => remove({ comment: c.name }).then(() => refresh(bankTransaction))}>
                    <Trash2 className="size-3.5" />
                </button>}
            </div>
            <p className="text-xs whitespace-pre-line pl-8 break-words">{htmlToText(c.content)}</p>
        </div>)}
        {removeError && <ErrorBanner error={removeError} />}
        <Textarea ref={ref} rows={3} value={text} placeholder={_("Add a note for the review")}
            className="text-sm mt-1"
            onChange={(e) => { setText(e.target.value); if (inputError) setInputError('') }}
            onKeyDown={(e) => {
                if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); post(text) }
                if (e.key === 'Escape') (e.target as HTMLTextAreaElement).blur()
            }} />
        {inputError && <span className="text-xs text-destructive">{inputError}</span>}
        {addError && <ErrorBanner error={addError} />}
        <div className="flex items-center gap-2">
            <Button size='sm' onClick={() => post(text)} disabled={adding}><MessageSquarePlus />{_("Add comment")}</Button>
            <span className="text-[11px] text-muted-foreground">{_("Ctrl+Enter")}</span>
        </div>
        <div className="flex flex-wrap items-center gap-1">
            <span className="text-[11px] text-muted-foreground">{_("Quick")}:</span>
            {QUICK_COMMENTS.map(q => <TagChip key={q} tag={_(q)} muted onClick={() => !adding && post(q)} />)}
        </div>
    </div>
}

/** Comment count button for a list row */
export const CommentCountButton = ({ count, onClick }: { count: number, onClick: () => void }) => {
    return <button type="button" onClick={(e) => { e.stopPropagation(); onClick() }}
        title={count ? _("{0} comments", [String(count)]) : _("Add comment")}
        aria-label={count ? _("{0} comments", [String(count)]) : _("Add comment")}
        className={cn("inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-xs hover:bg-muted",
            count ? "text-primary font-medium" : "text-muted-foreground/60 hover:text-foreground")}>
        {count ? <MessageSquare className="size-4" /> : <MessageSquarePlus className="size-4" />}
        {count || null}
    </button>
}

/* ---------- Tag filter for the list ---------- */

export const NO_TAGS = '__no_tags__'

export const TagFilterBar = ({ summary, total, selected, setSelected, onlyComments, setOnlyComments }: {
    summary?: Record<string, ReviewSummaryEntry>,
    total: number,
    selected: string[],
    setSelected: (tags: string[]) => void,
    onlyComments: boolean,
    setOnlyComments: (v: boolean) => void,
}) => {
    const { data: tagData } = useMintTags()
    const tagMap = useTagMap()

    const counts = useMemo(() => {
        const c: Record<string, number> = {}
        let tagged = 0, commented = 0
        for (const entry of Object.values(summary ?? {})) {
            if (entry.tags.length) tagged++
            if (entry.comment_count) commented++
            for (const t of entry.tags) c[t] = (c[t] ?? 0) + 1
        }
        return { c, tagged, commented }
    }, [summary])

    // Defined tags first (in their order), then any other tags people added
    const used = useMemo(() => {
        const defined = (tagData?.message ?? []).map(t => t.name).filter(t => counts.c[t])
        const extra = Object.keys(counts.c).filter(t => !tagMap[t]).sort()
        return [...defined, ...extra]
    }, [tagData, counts, tagMap])

    const toggle = (t: string) => setSelected(selected.includes(t) ? selected.filter(s => s !== t) : [...selected, t])
    const active = selected.length > 0 || onlyComments

    return <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-xs text-muted-foreground flex items-center gap-1"><TagIcon className="size-3.5" />{_("Tags")}</span>
        {used.length === 0 && <span className="text-xs text-muted-foreground">{_("No tags in this period yet. Open a line and add one.")}</span>}
        {used.map(t => <TagChip key={t} tag={t} color={tagMap[t]?.color} muted={selected.length > 0 && !selected.includes(t)}
            title={tagMap[t]?.description ?? undefined} onClick={() => toggle(t)}>
            <span className="opacity-70">{counts.c[t]}</span>
        </TagChip>)}
        <TagChip tag={_("No tags")} muted={!selected.includes(NO_TAGS)} color="gray" onClick={() => toggle(NO_TAGS)}>
            <span className="opacity-70">{total - counts.tagged}</span>
        </TagChip>
        <TagChip tag={_("Has comments")} muted={!onlyComments} color="blue" onClick={() => setOnlyComments(!onlyComments)}>
            <span className="opacity-70">{counts.commented}</span>
        </TagChip>
        {active && <button type="button" className="text-xs text-muted-foreground hover:text-foreground hover:underline" onClick={() => { setSelected([]); setOnlyComments(false) }}>{_("Clear")}</button>}
    </div>
}
