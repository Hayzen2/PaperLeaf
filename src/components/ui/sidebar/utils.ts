import type { ComputedRef, Ref } from 'vue'
import { createContext } from 'reka-ui'

/** Driven by the persisted --library-w variable set before first paint. */
export const SIDEBAR_WIDTH = 'var(--library-w)'
export const SIDEBAR_WIDTH_MOBILE = 'min(20rem, 88vw)'
export const SIDEBAR_WIDTH_ICON = '3rem'
export const SIDEBAR_MOBILE_BREAKPOINT = 768

export const [useSidebar, provideSidebarContext] = createContext<{
  state: ComputedRef<'expanded' | 'collapsed'>
  open: Ref<boolean>
  setOpen: (value: boolean) => void
  isMobile: Ref<boolean>
  openMobile: Ref<boolean>
  setOpenMobile: (value: boolean) => void
  toggleSidebar: () => void
}>('Sidebar')
