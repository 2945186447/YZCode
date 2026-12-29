# desktop-update-ui

DesktopUpdateButton replaces the removed help dropdown in workspace, settings and automation headers. Main owns update state, download and installation; the existing useDesktopUpdateMenu hook owns platform subscription disposal and stale-snapshot protection. The button only projects that state and forwards CheckForUpdates. Non-desktop/Preview retain their hidden policy. Disabled/checking states reject clicks; downloaded state shows version and restart action. No help links or feedback/vulnerability listeners are mounted.
