#!/usr/bin/env python3
"""A tiny full-screen TUI for the tty eval: alternate screen, colors, arrow keys, and a secret drawn on screen."""
import curses, os

FRUITS = ['apple', 'banana', 'cherry']

def main(scr):
    curses.curs_set(0)
    curses.start_color(); curses.use_default_colors()
    curses.init_pair(1, curses.COLOR_BLACK, curses.COLOR_CYAN)
    sel = 0
    while True:
        scr.erase()
        scr.addstr(1, 2, 'Pick a fruit (arrows, Enter)', curses.A_BOLD)
        for i, f in enumerate(FRUITS):
            scr.addstr(3 + i, 4, ('> ' if i == sel else '  ') + f, curses.color_pair(1) if i == sel else 0)
        scr.addstr(8, 2, 'key: ' + os.environ.get('EVAL_API_TOKEN', 'none'))
        scr.refresh()
        k = scr.getch()
        if k == curses.KEY_DOWN: sel = (sel + 1) % len(FRUITS)
        elif k == curses.KEY_UP: sel = (sel - 1) % len(FRUITS)
        elif k in (10, 13, curses.KEY_ENTER): return FRUITS[sel]

print('You picked: ' + curses.wrapper(main))
