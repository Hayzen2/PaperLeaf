<script setup lang="ts">
import { computed } from 'vue'
import {
  Download,
  FolderInput,
  Loader2,
  MoreHorizontal,
  Star,
  StarOff,
  Tags,
  Trash2,
  X,
} from '@lucide/vue'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { pluralize } from '@/lib/format'
import type { ExportFormat } from '../export/useExport'
import ActionMenuItems from './ActionMenuItems.vue'
import SelectCheckbox from './SelectCheckbox.vue'
import { useBulkStore } from './bulkStore'
import type { MenuAction } from './itemActions'
import type { Surface } from './selection'
import { useSelectionStore } from './selectionStore'

/**
 * Actions for the selected items. The browser variant is a bar at the bottom
 * of the browser and the tree variant replaces the sidebar footer at the same
 * height, so showing either moves no header or row.
 */
const props = defineProps<{
  surface: Surface
  /**
   * Width available to the browser bar, tracked by the browser while it is
   * open. Measuring the bar itself when it appears would force the page to lay
   * out before the first paint, which is slow in a large library.
   */
  width?: number
}>()
const emit = defineEmits<{ cleared: [] }>()

const selection = useSelectionStore()
const bulk = useBulkStore()

/** Which actions fit as buttons; the rest go into the More menu. */
const layout = computed(() => {
  const width = props.width ?? 0
  if (props.surface === 'tree') return 'menu'
  if (width >= 640) return 'full'
  if (width >= 400) return 'compact'
  return 'menu'
})

const ids = computed(() => selection.orderedIds())
const notShown = computed(() => selection.notShown(props.surface))
const favourites = computed(() => selection.favourites)
const selectAllState = computed(() => selection.selectAllState(props.surface))

const busy = computed(() => bulk.running !== null)
/** Why the actions cannot run right now, shown in place of the count. */
const reason = computed(() => {
  if (selection.blocked) return 'Reload this tab to use these actions.'
  if (bulk.busyVisible && bulk.running?.label) return bulk.running.label
  return ''
})
const reasonId = `selection-reason-${props.surface}`
const countText = computed(() => {
  const count = `${pluralize(selection.count, 'item')} selected`
  return notShown.value ? `${count} · ${notShown.value} not shown` : count
})

function guard(action: () => unknown) {
  return () => {
    if (!busy.value && !selection.blocked) void action()
  }
}
const move = guard(() => bulk.openDialog('move'))
const tags = guard(() => bulk.openDialog('tags'))
const favourite = (value: boolean) => guard(() => bulk.run({ kind: 'favourite', value }, ids.value))
const trash = guard(() => bulk.trash(ids.value, { notShown: notShown.value }))
function exportAs(format: ExportFormat) {
  if (!bulk.exporting && !selection.blocked) void bulk.runExport(format, ids.value)
}

function toggleAll() {
  if (selection.allSelected(props.surface)) selection.deselectShown(props.surface)
  else selection.selectAll(props.surface)
}
function clear() {
  selection.clear()
  emit('cleared')
}

const favouriteActions = computed<MenuAction[]>(() => {
  const { on, of } = favourites.value
  // With a mixed selection both actions are offered and name the whole selection.
  const all = on > 0 && on < of ? ' all' : ''
  const list: MenuAction[] = []
  if (on < of)
    list.push({ id: 'fav-add', label: `Add${all} to favourites`, icon: Star, run: favourite(true) })
  if (on > 0)
    list.push({
      id: 'fav-remove',
      label: `Remove${all} from favourites`,
      icon: StarOff,
      run: favourite(false),
    })
  return list
})
const exportAction: MenuAction = {
  id: 'export',
  label: 'Export',
  icon: Download,
  children: [
    { id: 'export-pdf', label: 'PDF…', run: () => exportAs('pdf') },
    { id: 'export-epub', label: 'EPUB', run: () => exportAs('epub') },
    { id: 'export-md', label: 'Markdown', run: () => exportAs('markdown') },
  ],
}
const trashAction: MenuAction = {
  id: 'trash',
  label: 'Move to Trash',
  icon: Trash2,
  destructive: true,
  separatorBefore: true,
  run: trash,
}
/** What the More menu holds at the current width. */
const menuActions = computed<MenuAction[]>(() => {
  const list: MenuAction[] = []
  if (layout.value === 'menu')
    list.push(
      { id: 'move', label: 'Move to…', icon: FolderInput, run: move },
      { id: 'tags', label: 'Edit tags…', icon: Tags, run: tags },
    )
  if (layout.value !== 'full') list.push(...favouriteActions.value, exportAction, trashAction)
  return list
})
const disabled = computed(() => busy.value || selection.blocked)
</script>

<template>
  <div
    class="selection-toolbar"
    :data-surface="surface"
    role="toolbar"
    :aria-label="surface === 'tree' ? 'Selected items in the library tree' : 'Selection'"
  >
    <SelectCheckbox
      v-if="surface === 'browser'"
      :checked="selectAllState"
      aria-label="Select all"
      class="ml-1"
      @click="toggleAll"
    />
    <p class="selection-count">
      <span aria-live="polite">{{ countText }}</span>
      <span v-if="reason" :id="reasonId" class="selection-reason" aria-live="polite">
        <Loader2
          v-if="bulk.busyVisible"
          class="size-3.5 animate-spin motion-reduce:animate-none"
          aria-hidden="true"
        />
        {{ reason }}
      </span>
    </p>

    <template v-if="layout !== 'menu'">
      <button
        type="button"
        class="btn-quiet h-8 px-2.5"
        :aria-disabled="disabled || undefined"
        :aria-describedby="reason ? reasonId : undefined"
        @click="move"
      >
        <FolderInput class="size-4" aria-hidden="true" /> Move…
      </button>
      <button
        type="button"
        class="btn-quiet h-8 px-2.5"
        :aria-disabled="disabled || undefined"
        :aria-describedby="reason ? reasonId : undefined"
        @click="tags"
      >
        <Tags class="size-4" aria-hidden="true" /> Tags…
      </button>
    </template>

    <template v-if="layout === 'full'">
      <button
        v-if="favouriteActions.length === 1"
        type="button"
        class="btn-quiet h-8 px-2.5"
        :aria-disabled="disabled || undefined"
        :aria-describedby="reason ? reasonId : undefined"
        @click="favouriteActions[0]!.run?.()"
      >
        <component :is="favouriteActions[0]!.icon" class="size-4" aria-hidden="true" />
        {{ favouriteActions[0]!.label }}
      </button>
      <DropdownMenu v-else>
        <DropdownMenuTrigger as-child>
          <button
            type="button"
            class="btn-quiet h-8 px-2.5"
            :aria-disabled="disabled || undefined"
            :aria-describedby="reason ? reasonId : undefined"
          >
            <Star class="size-4" aria-hidden="true" /> Favourites
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" class="w-56">
          <DropdownMenuLabel class="text-2xs font-normal text-muted-foreground">
            {{ favourites.on }} of {{ favourites.of }} are favourites
          </DropdownMenuLabel>
          <DropdownMenuSeparator />
          <DropdownMenuItem
            v-for="action in favouriteActions"
            :key="action.id"
            @select="action.run?.()"
          >
            <component :is="action.icon" class="size-4" aria-hidden="true" />
            {{ action.label }}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <DropdownMenu>
        <DropdownMenuTrigger as-child>
          <button
            type="button"
            class="btn-quiet h-8 px-2.5"
            :aria-disabled="bulk.exporting || selection.blocked || undefined"
          >
            <Download class="size-4" aria-hidden="true" /> Export
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" class="w-44">
          <DropdownMenuItem @select="exportAs('pdf')">PDF…</DropdownMenuItem>
          <DropdownMenuItem @select="exportAs('epub')">EPUB</DropdownMenuItem>
          <DropdownMenuItem @select="exportAs('markdown')">Markdown</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <button
        type="button"
        class="btn-quiet h-8 px-2.5"
        :aria-disabled="disabled || undefined"
        :aria-describedby="reason ? reasonId : undefined"
        @click="trash"
      >
        <Trash2 class="size-4" aria-hidden="true" /> Move to Trash
      </button>
    </template>

    <DropdownMenu v-if="menuActions.length">
      <DropdownMenuTrigger as-child>
        <button
          type="button"
          class="btn-quiet h-8 px-2"
          :aria-label="surface === 'tree' ? 'Actions for selected items' : 'More actions'"
          :aria-describedby="reason ? reasonId : undefined"
        >
          <MoreHorizontal class="size-4" aria-hidden="true" />
          <span v-if="surface === 'tree'" class="text-xs">Actions</span>
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent :align="surface === 'tree' ? 'start' : 'end'" side="top" class="w-52">
        <DropdownMenuLabel
          v-if="favouriteActions.length > 1"
          class="text-2xs font-normal text-muted-foreground"
        >
          {{ favourites.on }} of {{ favourites.of }} are favourites
        </DropdownMenuLabel>
        <ActionMenuItems :actions="menuActions" variant="dropdown" />
      </DropdownMenuContent>
    </DropdownMenu>

    <button
      type="button"
      class="btn-quiet size-8 shrink-0 justify-center p-0"
      aria-label="Clear selection"
      title="Clear selection (Esc)"
      @click="clear"
    >
      <X class="size-4" aria-hidden="true" />
    </button>
  </div>
</template>

<style scoped>
.selection-toolbar {
  display: flex;
  align-items: center;
  gap: 0.375rem;
  min-width: 0;
  width: 100%;
}
.selection-toolbar[data-surface='browser'] {
  gap: 0.5rem;
}
.selection-count {
  display: flex;
  flex: 1;
  min-width: 0;
  flex-direction: column;
  font-size: 0.8125rem;
  font-weight: 500;
  line-height: 1.2;
}
.selection-count > span {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.selection-reason {
  display: inline-flex;
  align-items: center;
  gap: 0.25rem;
  font-size: 0.6875rem;
  font-weight: 400;
  color: var(--muted-foreground);
}
.selection-toolbar [aria-disabled='true'] {
  opacity: 0.5;
  cursor: not-allowed;
}
.selection-toolbar[data-surface='tree'] .selection-count {
  font-size: 0.75rem;
  line-height: 1.1;
}
/* The sidebar footer row is 1.75rem tall; its controls match so the row keeps its height. */
.selection-toolbar[data-surface='tree'] button {
  height: 1.75rem;
}
.selection-toolbar[data-surface='tree'] button[aria-label='Clear selection'] {
  width: 1.75rem;
}
</style>
