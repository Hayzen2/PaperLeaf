<script setup lang="ts">
import {
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuShortcut,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
} from '@/components/ui/context-menu'
import {
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
} from '@/components/ui/dropdown-menu'
import type { MenuAction } from '../composables/useItemActions'

/** Shows the same actions in right-click menus and dropdown menus. */
defineProps<{ actions: MenuAction[]; variant: 'context' | 'dropdown' }>()
</script>

<template>
  <template v-for="action in actions" :key="action.id">
    <template v-if="variant === 'context'">
      <ContextMenuSeparator v-if="action.separatorBefore" />
      <ContextMenuSub v-if="action.children">
        <ContextMenuSubTrigger>
          <component :is="action.icon" v-if="action.icon" class="size-4" aria-hidden="true" />
          {{ action.label }}
        </ContextMenuSubTrigger>
        <ContextMenuSubContent class="w-40">
          <ContextMenuItem v-for="child in action.children" :key="child.id" @select="child.run?.()">
            {{ child.label }}
          </ContextMenuItem>
        </ContextMenuSubContent>
      </ContextMenuSub>
      <ContextMenuItem
        v-else
        :variant="action.destructive ? 'destructive' : 'default'"
        @select="action.run?.()"
      >
        <component :is="action.icon" v-if="action.icon" class="size-4" aria-hidden="true" />
        {{ action.label }}
        <ContextMenuShortcut v-if="action.shortcut">{{ action.shortcut }}</ContextMenuShortcut>
      </ContextMenuItem>
    </template>
    <template v-else>
      <DropdownMenuSeparator v-if="action.separatorBefore" />
      <DropdownMenuSub v-if="action.children">
        <DropdownMenuSubTrigger>
          <component :is="action.icon" v-if="action.icon" class="size-4" aria-hidden="true" />
          {{ action.label }}
        </DropdownMenuSubTrigger>
        <DropdownMenuSubContent class="w-40">
          <DropdownMenuItem
            v-for="child in action.children"
            :key="child.id"
            @select="child.run?.()"
          >
            {{ child.label }}
          </DropdownMenuItem>
        </DropdownMenuSubContent>
      </DropdownMenuSub>
      <DropdownMenuItem
        v-else
        :variant="action.destructive ? 'destructive' : 'default'"
        @select="action.run?.()"
      >
        <component :is="action.icon" v-if="action.icon" class="size-4" aria-hidden="true" />
        {{ action.label }}
        <DropdownMenuShortcut v-if="action.shortcut">{{ action.shortcut }}</DropdownMenuShortcut>
      </DropdownMenuItem>
    </template>
  </template>
</template>
