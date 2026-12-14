#!/usr/bin/env python3
"""Run a program in a real pseudo-terminal (PTY) of a fixed size, relaying raw bytes both ways.

    ptyhost.py COLS ROWS -- program [args...]

stdin  -> the program's terminal input (keystrokes, escape sequences, Ctrl-C as \\x03)
stdout <- everything the program draws (colors, cursor moves, alternate screen)
Exit code: the program's exit code (128+N if killed by signal N).
Used by stage.mjs's tty() so full-screen and interactive programs work without a native Node module.
"""
import fcntl, os, pty, select, signal, struct, sys, termios

def main():
    if len(sys.argv) < 5 or sys.argv[3] != '--':
        sys.stderr.write(__doc__); sys.exit(2)
    cols, rows, argv = int(sys.argv[1]), int(sys.argv[2]), sys.argv[4:]
    pid, fd = pty.fork()
    if pid == 0:
        os.environ['TERM'] = os.environ.get('TERM_OVERRIDE') or 'xterm-256color'
        os.environ['COLUMNS'], os.environ['LINES'] = str(cols), str(rows)
        try: os.execvp(argv[0], argv)
        except OSError as e: sys.stderr.write(f'ptyhost.py: cannot run {argv[0]}: {e}\n'); os._exit(127)
    fcntl.ioctl(fd, termios.TIOCSWINSZ, struct.pack('HHHH', rows, cols, 0, 0))
    os.kill(pid, signal.SIGWINCH)
    signal.signal(signal.SIGTERM, lambda *_: os.kill(pid, signal.SIGHUP))
    stdin, stdout = sys.stdin.fileno(), sys.stdout.fileno()
    inputs = [fd, stdin]
    while True:
        try: r, _, _ = select.select(inputs, [], [])
        except InterruptedError: continue
        if fd in r:
            try: data = os.read(fd, 65536)
            except OSError: data = b''          # EIO: the program closed the terminal (exited)
            if not data: break
            os.write(stdout, data)
        if stdin in r:
            data = os.read(stdin, 65536)
            if not data: inputs.remove(stdin)   # our stdin closed: keep relaying output until the program exits
            else: os.write(fd, data)
    _, status = os.waitpid(pid, 0)
    sys.exit(os.WEXITSTATUS(status) if os.WIFEXITED(status) else 128 + os.WTERMSIG(status))

if __name__ == '__main__':
    main()
