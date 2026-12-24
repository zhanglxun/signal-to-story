import { useState } from "react"

import { safeStorage } from "@/lib/format"

/** Reading notes stay in this browser, like the bookshelf. */
export type Note = { id: string; quote: string; text: string; at: number }

const key = (documentId: string) => `reader.notes.${documentId}`

function load(documentId: string): Note[] {
  try {
    const raw: unknown = JSON.parse(
      safeStorage()?.getItem(key(documentId)) ?? "[]",
    )
    return Array.isArray(raw)
      ? raw.filter(
          (n): n is Note =>
            typeof n?.id === "string" &&
            typeof n.quote === "string" &&
            typeof n.text === "string",
        )
      : []
  } catch {
    return []
  }
}

export function useNotes(documentId: string) {
  const [notes, set] = useState(() => load(documentId))
  const save = (next: Note[]) => {
    set(next)
    try {
      safeStorage()?.setItem(key(documentId), JSON.stringify(next))
    } catch {
      // Storage full or blocked: the note lasts for this visit.
    }
  }
  return {
    notes,
    add: (note: { quote?: string; text?: string }) =>
      save([
        {
          id: crypto.randomUUID(),
          quote: note.quote ?? "",
          text: note.text ?? "",
          at: Date.now(),
        },
        ...notes,
      ]),
    edit: (id: string, text: string) =>
      save(notes.map((n) => (n.id === id ? { ...n, text } : n))),
    remove: (id: string) => save(notes.filter((n) => n.id !== id)),
  }
}
