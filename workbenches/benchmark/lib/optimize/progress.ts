/**
 * The text an optimization's request answers with, written while the work goes on: whoever reads it
 * — the request that started it, or a later one after a lost connection — gets it from its start.
 */
export class Progress {
  private text = "";
  private done = false;
  private wake: (() => void)[] = [];

  say(line: string): void {
    this.text += `${line}\n`;
    this.stir();
  }

  end(): void {
    this.done = true;
    this.stir();
  }

  private stir(): void {
    for (const resume of this.wake.splice(0)) resume();
  }

  async *read(): AsyncGenerator<string> {
    for (let at = 0; ;) {
      if (at < this.text.length) {
        const more = this.text.slice(at);
        at = this.text.length;
        yield more;
      } else if (this.done) {
        return;
      } else {
        await new Promise<void>((resolve) => this.wake.push(resolve));
      }
    }
  }
}
