import { slug } from "@/lib/frappe"
import { cn } from "@/lib/utils"
import _ from "@/lib/translate"
import { canPeek, usePeekOpener } from "./peek"

type PeekLinkProps = {
    doctype: string,
    name: string,
    /** For doctype "Party" */
    partyType?: string | null,
    label?: string,
    className?: string,
    children?: React.ReactNode,
}

/**
 * A document or party name that opens in the peek drawer.
 * Doctypes the drawer cannot show open in the desk in a new tab instead.
 */
const PeekLink = ({ doctype, name, partyType, label, className, children }: PeekLinkProps) => {
    const open = usePeekOpener()

    if (!name) return null

    if (!canPeek(doctype, partyType)) {
        const deskDoctype = doctype === 'Party' ? partyType : doctype
        if (!deskDoctype) return <span className={className}>{children ?? name}</span>
        return <a target="_blank" rel="noreferrer"
            href={`/app/${slug(deskDoctype)}/${encodeURIComponent(name)}`}
            className={cn("underline underline-offset-4", className)}>{children ?? name}</a>
    }

    return <button type="button"
        onClick={(e) => {
            e.stopPropagation()
            open({ doctype, name, partyType: partyType ?? undefined, label })
        }}
        title={doctype === 'Party' ? _("Show {0} summary", [name]) : _("Preview {0}", [name])}
        className={cn("underline underline-offset-4 decoration-dotted hover:decoration-solid text-left cursor-pointer hover:text-primary", className)}>
        {children ?? name}
    </button>
}

export default PeekLink
