// Finding Lego sets in Rebrickable's list, and whose they are.
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, describe, test } from "node:test";
import { gzipSync } from "node:zlib";
import { database, people, skip, type TestDb } from "./setup";

const FILES: Record<string, string> = {
    themes: "id,name,parent_id\n158,Star Wars,\n171,Ultimate Collector Series,158\n721,Icons,\n501,Gear,\n",
    sets: "set_num,name,year,theme_id,num_parts,img_url\n75192-1,Millennium Falcon,2017,171,7541,\n75257-1,Millennium Falcon,2019,158,1353,\n10497-1,Galaxy Explorer,2022,721,1254,\n42083-1,Bugatti Chiron,2018,721,3599,\n850-1,Galaxy Explorer Key Chain,2019,501,0,\n4000-1,Tour,2010,721,10,\n4000-2,Tour Again,2011,721,12,\n",
};

describe("Lego", { skip }, () => {
    let d: TestDb;
    let who: Awaited<ReturnType<typeof people>>;
    let lego: typeof import("../../lib/lego-sets");
    let things: typeof import("../../lib/things");
    let undo: typeof import("../../lib/undo");
    let server: Server;
    let asked = 0;
    let down = true;

    before(async () => {
        server = createServer((req, res) => {
            asked++;
            const file = FILES[req.url!.slice(1).replace(".csv.gz", "")];
            res.writeHead(down ? 503 : 200).end(down ? "" : gzipSync(file));
        });
        await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
        process.env.REBRICKABLE_BASE_URL = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
        d = await database();
        who = await people(d);
        [lego, things, undo] = await Promise.all([import("../../lib/lego-sets"), import("../../lib/things"), import("../../lib/undo")]);
    });
    after(async () => {
        server.close();
        await d.drop();
    });
    const nums = (found: { sets: { setNum: string }[] }) => found.sets.map((s) => s.setNum);

    test("without the list it says so, and does not ask again straight away", async (t) => {
        t.mock.method(console, "error", () => {});
        assert.deepEqual(await lego.findLego(who.alex, "75192"), { query: "75192", sets: [], clear: false, failed: true });
        const before = asked;
        assert.equal((await lego.findLego(who.alex, "75192")).failed, true);
        assert.equal(asked, before);
    });

    test("the list is read once, and a set is found by number or name", async (t) => {
        down = false;
        t.mock.timers.enable({ apis: ["Date"], now: Date.now() + 10 * 60 * 1000 });
        const before = asked;
        const found = await lego.findLego(who.alex, "LEGO 75192");
        t.mock.timers.reset();
        assert.deepEqual([nums(found), found.clear, found.sets[0].theme], [["75192-1"], true, "Star Wars › Ultimate Collector Series"]);
        assert.deepEqual(nums(await lego.findLego(who.alex, "millennium falcon")), ["75257-1", "75192-1"]);
        assert.deepEqual(nums(await lego.findLego(who.alex, "falcon collector")), ["75192-1"]);
        // Two sets share the number, and a key ring is no set.
        const shared = await lego.findLego(who.alex, "4000");
        assert.deepEqual([nums(shared), shared.clear], [["4000-1", "4000-2"], false]);
        assert.deepEqual(nums(await lego.findLego(who.alex, "galaxy explorer")), ["10497-1"]);
        assert.equal(await lego.refreshLegoSets(), null);
        assert.equal(asked, before + 2);
    });

    test("a photo and a shop's name are believed only when the name and number agree", async () => {
        const box = { number: "75192", name: "Millennium Falcon", theme: "Star Wars", pieces: null };
        const sure = await lego.findLegoBox(who.alex, box);
        assert.deepEqual([nums(sure), sure.clear], [["75192-1"], true]);
        const misread = await lego.findLegoBox(who.alex, { ...box, number: "42083" });
        assert.deepEqual([nums(misread), misread.clear], [["75257-1", "75192-1", "42083-1"], false]);
        const counted = await lego.findLegoBox(who.alex, { ...box, number: null, pieces: 7541 });
        assert.deepEqual([nums(counted), counted.clear], [["75192-1", "75257-1"], true]);
        const product = await lego.findLegoProduct(who.alex, "LEGO Icons Galaxy Explorer 10497, 4000 in stock");
        assert.deepEqual([nums(product), product.clear], [["10497-1"], true]);
    });

    test("a set is the household's alone, and comes back when undone", async () => {
        const [set] = await d.db.insert(d.schema.things).values({ householdId: who.alex.householdId, category: "Lego", name: "Millennium Falcon", legoSetNum: "75192-1" }).returning();
        const owned = async (viewer: typeof who.alex) => (await lego.findLego(viewer, "75192")).sets[0].owned;
        assert.deepEqual([await owned(who.sam), await owned(who.robin)], [1, 0]);
        assert.equal((await things.getThing(who.sam, set.id))?.lego?.pieces, 7541);
        assert.equal(await things.getThing(who.robin, set.id), null);
        await undo.removeWithUndo(who.alex, "thing", set.id, set.name);
        assert.equal(await owned(who.alex), 0);
        await undo.undoRemoval(who.alex, (await undo.lastRemoval(who.alex))!.id);
        assert.equal(await owned(who.alex), 1);
    });
});
