# Legacy Duplicate Mapping Prompt

Use only for historical rows already explicitly marked as confirmed duplicates.

1. Inspect the private workbook and identify records carrying an explicit final duplicate marker.
2. Review linked original SMS/email evidence for each candidate and proposed survivor.
3. Require an explicit surviving canonical Transaction ID.
4. Confirm the survivor exists and is not rejected, archived, conflicted or itself a duplicate.
5. Preserve the existing review reason and append a clearly labelled survivor marker only when evidence and an explicit decision agree.
6. Leave ambiguous candidates unchanged and explain why they are blocked.

Do not archive rows, change financial facts, rewrite Change Log, alter Rules/Config, or infer a survivor from amount/date alone.

After mapping, request a read-only preview from the Apps Script maintenance function. Applying the migration is a separate human action.

Return masked IDs, evidence types, reference agreement, timestamp precision, status and reason. Never reproduce raw bank messages, full account/card numbers or personal identifiers.
