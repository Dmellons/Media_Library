// lib/turns.ts — who goes first when a person and a background job want the same
// slow thing. People are never held up by each other here (the server has its own
// queue); background work goes one at a time and waits until nobody is asking.

export class Turns {
    private people = 0;
    private background: Promise<unknown> = Promise.resolve();
    private quiet: (() => void)[] = [];

    async take<T>(background: boolean, work: () => Promise<T>): Promise<T> {
        if (background) {
            const turn = this.background.then(async () => {
                while (this.people > 0) await new Promise<void>((resolve) => this.quiet.push(resolve));
                return work();
            });
            this.background = turn.catch(() => {});
            return turn;
        }
        this.people++;
        try {
            return await work();
        } finally {
            if (--this.people === 0) this.quiet.splice(0).forEach((resolve) => resolve());
        }
    }
}
