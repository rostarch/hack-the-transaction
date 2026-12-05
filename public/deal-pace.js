(function (root) {
  function createDealShow({ onApply, cardMs = 1000, holeMs = 1000, gapMs = 2000 } = {}) {
    const tables = new Map();
    const wait = (ev) => ev.type === 'card' ? cardMs : ev.type === 'hole_reveal' ? holeMs : ev.type === 'settle' ? gapMs : 30;
    function arm(tid) {
      const st = tables.get(tid); if (!st || st.timer) return;
      if (!st.cur) { if (!st.latest) return; st.cur = { id: st.latest.id, i: 0 }; }
      const r = st.rounds.get(st.cur.id);
      if (!r) { st.cur = null; return; }
      if (st.cur.i < r.events.length) {
        const ev = r.events[st.cur.i++];
        onApply(ev);
        st.timer = setTimeout(() => { st.timer = null; arm(tid); }, wait(ev));
        return;
      }
      if (!r.done) return;
      if (st.latest && st.latest.id !== st.cur.id) {
        st.cur = { id: st.latest.id, i: 0 };
        for (const k of [...st.rounds.keys()]) if (k !== st.latest.id) st.rounds.delete(k);
        arm(tid);
      } else {
        st.cur = null;
        for (const k of [...st.rounds.keys()]) if (k !== r.id) st.rounds.delete(k);
      }
    }
    function record(ev) {
      if (!['round_start', 'card', 'hole_reveal', 'decision', 'settle'].includes(ev.type)) return;
      const tid = ev.tableId; if (!tid) return;
      const st = tables.get(tid) ?? { rounds: new Map(), latest: null, cur: null, timer: null };
      tables.set(tid, st);
      const rid = ev.data?.roundId;
      if (ev.type === 'round_start') {
        const r = { id: rid, events: [ev], done: false };
        st.rounds.set(rid, r); st.latest = r;
      } else if (rid) {
        const r = st.rounds.get(rid) ?? { id: rid, events: [], done: ev.type === 'settle' };
        r.events.push(ev);
        if (ev.type === 'settle') r.done = true;
        st.rounds.set(rid, r);
      }
      arm(tid);
    }
    function reset() { for (const st of tables.values()) clearTimeout(st.timer); tables.clear(); }
    return { record, reset };
  }
  root.createDealShow = createDealShow;
})(typeof window !== 'undefined' ? window : globalThis);
