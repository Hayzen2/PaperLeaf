<script setup lang="ts">
import type { SidebarProps } from '.'
import { cn } from 'cn'
import { Sheet, SheetContent } from '@/components/ui/sheet'
import SheetDescription from '@/components/ui/sheet/SheetDescription.vue'
import SheetHeader from '@/components/ui/sheet/SheetHeader.vue'
import SheetTitle from '@/components/ui/sheet/SheetTitle.vue'
import { SIDEBAR_WIDTH_MOBILE, useSidebar } from './utils'

defineOptions({
  inheritAttrs: false,
})

const props = withDefaults(defineProps<SidebarProps & { label?: string; resizing?: boolean }>(), {
  side: 'left',
  variant: 'sidebar',
  collapsible: 'offcanvas',
  label: 'Sidebar',
  resizing: false,
})

const { isMobile, state, openMobile, setOpenMobile } = useSidebar()
</script>

<template>
  <div
    v-if="collapsible === 'none'"
    data-slot="sidebar"
    :class="cn('bg-sidebar text-sidebar-foreground flex w-(--sidebar-width) flex-col', props.class)"
    v-bind="$attrs"
  >
    <slot />
  </div>

  <Sheet v-else-if="isMobile" :open="openMobile" @update:open="setOpenMobile">
    <SheetContent
      data-sidebar="sidebar"
      data-slot="sidebar"
      data-mobile="true"
      :side="side"
      class="bg-sidebar text-sidebar-foreground w-(--sidebar-width) gap-0 p-0 [&>button]:hidden"
      :style="{
        '--sidebar-width': SIDEBAR_WIDTH_MOBILE,
      }"
    >
      <SheetHeader class="sr-only">
        <SheetTitle>{{ label }}</SheetTitle>
        <SheetDescription>{{ label }} navigation</SheetDescription>
      </SheetHeader>
      <div class="flex h-full w-full flex-col pt-safe pb-safe">
        <slot />
      </div>
    </SheetContent>
  </Sheet>

  <!--
    Paperleaf desktop variant: an in-flow column (not fixed) so it sits below the
    app header. The column animates its width while the content slides with a
    transform, so text inside never reflows during the transition.
  -->
  <aside
    v-else
    class="group peer text-sidebar-foreground relative hidden shrink-0 overflow-hidden md:block"
    data-slot="sidebar"
    :aria-label="label"
    :data-state="state"
    :data-collapsible="state === 'collapsed' ? collapsible : ''"
    :data-variant="variant"
    :data-side="side"
    :inert="state === 'collapsed' || undefined"
    :style="{ width: state === 'collapsed' ? '0px' : 'var(--sidebar-width)' }"
    :class="resizing ? '' : 'transition-[width] duration-200 ease-[var(--ease-out)]'"
  >
    <div
      :class="
        cn(
          'bg-sidebar absolute inset-y-0 flex w-(--sidebar-width) flex-col border-sidebar-border',
          side === 'left' ? 'left-0 border-r' : 'right-0 border-l',
          resizing ? '' : 'transition-transform duration-200 ease-[var(--ease-out)]',
          state === 'collapsed'
            ? side === 'left'
              ? '-translate-x-full'
              : 'translate-x-full'
            : 'translate-x-0',
          props.class,
        )
      "
      v-bind="$attrs"
    >
      <slot />
    </div>
  </aside>
</template>
