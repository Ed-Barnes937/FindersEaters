// The component gallery (dev only, /dev/gallery): every base component in its
// states, in the scheme the browser asks for. Strings are fake data.
import { useState, type ReactNode } from 'react'

import { AppHeader } from '../ui/AppHeader.tsx'
import { BottomNav } from '../ui/BottomNav.tsx'
import { Button, IconButton } from '../ui/Button.tsx'
import { PlusIcon, SettingsIcon } from '../ui/icons.tsx'
import { Sheet, SheetClose } from '../ui/Sheet.tsx'
import { TextField } from '../ui/TextField.tsx'
import { useUndoToast } from '../ui/UndoToast.tsx'
import styles from './Gallery.module.scss'

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className={styles.section} aria-label={title}>
      <h2 className={styles.label}>{title}</h2>
      {children}
    </section>
  )
}

export function Gallery() {
  const showUndo = useUndoToast()
  const [ticked, setTicked] = useState(false)

  return (
    <main className={styles.page}>
      <p className={styles.intro}>Component gallery · dev only</p>

      <Section title="App header">
        <div className={styles.frame}>
          <AppHeader
            title="Recipes"
            subtitle="124 recipes"
            actions={
              <>
                <IconButton label="Import">
                  <PlusIcon />
                </IconButton>
                <IconButton label="Settings">
                  <SettingsIcon />
                </IconButton>
              </>
            }
          />
        </div>
        <div className={styles.frame}>
          <AppHeader title="Plan" subtitle="13-19 Oct · 5 recipes · 3 on a day" />
        </div>
      </Section>

      <Section title="Buttons">
        <div className={styles.suggestionActions}>
          <Button>Add</Button>
          <Button variant="secondary">Another</Button>
          <Button variant="secondary">Swap</Button>
        </div>
        <div className={styles.row}>
          <Button variant="quiet">Why this?</Button>
          <Button variant="quiet">Edit</Button>
        </div>
        <div className={styles.footerRow}>
          <Button variant="secondary" size="large" fullWidth>
            Confirm 12
          </Button>
          <Button size="large">Done</Button>
        </div>
        <div className={styles.row}>
          <Button disabled>Add</Button>
          <Button variant="secondary" disabled>
            Another
          </Button>
          <Button variant="quiet" disabled>
            Why this?
          </Button>
        </div>
      </Section>

      <Section title="Text field">
        <TextField label="Link" placeholder="https://" inputMode="url" />
        <TextField label="Link" defaultValue="https://www.bbcgoodfood.com/recipes/chilli" />
        <TextField
          label="Link"
          defaultValue="bbc good food chilli"
          error="Paste a full web address."
        />
        <TextField label="Link" description="Import from a recipe page." disabled />
      </Section>

      <Section title="Sheet">
        <div className={styles.row}>
          <Sheet
            trigger={<Button variant="secondary">Why this?</Button>}
            title="Why Pasta e ceci?"
            description="Longer bars count for more."
            footer={<SheetClose render={<Button size="large" fullWidth />}>Done</SheetClose>}
          >
            <ul className={styles.list}>
              <li>Uses the rest of the fennel from Fennel and sausage pasta</li>
              <li>Not had in 7 weeks</li>
              <li>Second pasta this week</li>
            </ul>
          </Sheet>
          <Sheet
            fullHeight
            trigger={<Button variant="secondary">Filters</Button>}
            title="Filters"
            footer={
              <SheetClose render={<Button size="large" fullWidth />}>Show 12 recipes</SheetClose>
            }
          >
            <TextField label="With ingredient" placeholder="fennel" />
          </Sheet>
        </div>
      </Section>

      <Section title="Toast with undo">
        <div className={styles.row}>
          <Button
            variant="secondary"
            onClick={() => {
              setTicked(true)
              showUndo('Onions ticked', () => setTicked(false))
            }}
          >
            Tick Onions
          </Button>
          <span className={styles.status} role="status">
            {ticked ? 'Onions: ticked' : 'Onions: to get'}
          </span>
        </div>
      </Section>

      <Section title="Bottom navigation">
        <div className={styles.frame}>
          <BottomNav placement="inline" />
        </div>
        <p className={styles.note}>
          In the app it is fixed to the bottom of the screen and marks the current destination: see
          /recipes, /plan and /shopping.
        </p>
      </Section>
    </main>
  )
}
