export default defineAppConfig({
  ui: {
    colors: {
      primary: 'lime',
      neutral: 'stone'
    },
    // Boxy controls to match the 4px corners everywhere else.
    switch: {
      slots: { base: 'rounded-sm', thumb: 'rounded-[2px]' }
    },
    // Stacking: session slide-over z-40 < code panel z-45 < dialogs and menus z-50 < folder Allow popup z-60 < toasts z-100.
    // (Nuxt UI gives these no z-index of their own, so the panels' z would otherwise cover them.)
    modal: { slots: { overlay: 'z-50', content: 'z-50' } },
    popover: { slots: { content: 'z-50' } },
    dropdownMenu: { slots: { content: 'z-50' } },
    select: { slots: { content: 'z-50' } },
    selectMenu: { slots: { content: 'z-50' } }
  }
})
