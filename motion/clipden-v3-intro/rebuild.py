from pathlib import Path
import sys,subprocess
ROOT=Path(__file__).resolve().parent
def run(*args):subprocess.run([str(x) for x in args],cwd=ROOT,check=True)
def main():
    for name in ['output','qa']:(ROOT/name).mkdir(exist_ok=True)
    run(sys.executable,'apply_intro.py')
    run(sys.executable,'render_intro.py')
    run(sys.executable,'verify_scope.py')
if __name__=='__main__':main()
