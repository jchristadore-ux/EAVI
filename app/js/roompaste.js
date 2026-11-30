/* roompaste.js — a room record pasted from the client's room directory, set against the inventory.
 * The directory has no export: a room's record is copied from its screen ("Key: Value", one per line) and pasted here,
 * one room or several at a time. The record is read, the room it names is found, the devices it names are matched to the
 * devices recorded in that room, and the result is shown before anything is written:
 *   fill       — the inventory has no value; the directory's value can be filled in
 *   same       — both hold the same value; nothing to do
 *   different  — both hold a value and they differ; the inventory's value is kept and the difference is shown
 *   not in the inventory — a device the directory names that the room's record does not have; it can be added as
 *                "Listed — not yet seen", never as seen
 * Nothing is guessed: a value is filled only where the inventory is empty, only when it is ticked, and every filled
 * value records that it came from the room directory. A value inferred rather than read (the conferencing platform from
 * a Zoom status line, a match made on the kind of device alone) is offered unticked. Nothing is ever overwritten. */
(function () {
  'use strict';
  const EV = window.EV, U = EV.U, S = EV.S, store = EV.store, R = EV.rules;
  const RP = (EV.roomPaste = {});
  const I = function () { return EV.inv; };   /* inventory.js loads after this file */

  /* ------------------------------------------------------------------ reading the pasted text */
  /* label as the directory writes it → what it is; labels are compared without case, "(s)" or punctuation */
  RP.KEYS = [
    ['room', 'room_id', ['room', 'room id', 'room name']],
    ['office', 'office', ['office', 'location', 'site']],
    ['snapshot', 'snapshot', ['snapshot', 'as of']],
    ['reported health', 'health', ['reported health', 'health']],
    ['zoom status', 'zoom', ['zoom status']],
    ['issue', 'issue', ['issue', 'issues']],
    ['system', 'system', ['system', 'system type']],
    ['platform', 'platform', ['platform']],
    ['camera', 'camera', ['camera', 'cameras']],
    ['audio dsp', 'audio', ['audio dsp', 'audio', 'dsp']],
    ['controller', 'controllers', ['controller', 'controllers']],
    ['room computer serial', 'pc_serial', ['room computer serial', 'computer serial', 'pc serial']],
    ['device ip addresses', 'device_ips', ['device ip addresses', 'device ips', 'ip addresses']],
    ['controller serials', 'ctl_serials', ['controller serials', 'controller serial']],
    ['controller ips', 'ctl_ips', ['controller ips', 'controller ip']],
    ['notes', 'notes', ['notes', 'note']]
  ];
  const label = function (s) { return String(s == null ? '' : s).toLowerCase().replace(/\(s\)/g, '').replace(/[^a-z0-9]+/g, ' ').trim(); };
  const keyOf = function (lbl) { const n = label(lbl); const k = RP.KEYS.find(function (x) { return x[2].indexOf(n) >= 0; }); return k ? k[1] : null; };
  /* a value the directory leaves empty in words is empty */
  const nothing = function (v) { return U.blank(v) || /^(n\/?a|none|-+|—|null|not applicable|unknown)$/i.test(String(v).trim()); };
  const squash = function (s) { return String(s == null ? '' : s).replace(/\s+/g, ' ').trim(); };

  /* text → { rooms: [{ line, values: {key: text}, order: [[label, text, line]], unknown: [[label, text]] }], problems: [] } */
  RP.parse = function (text) {
    const lines = String(text == null ? '' : text).replace(/^﻿/, '').split(/\r\n|\n|\r/);
    const rooms = [], problems = [];
    let cur = null, last = null;
    lines.forEach(function (raw, i) {
      const line = i + 1, t = raw.replace(/\t/g, ' ').trim();
      if (!t) { last = null; return; }
      const m = /^([^:]{1,40}?)\s*:\s*(.*)$/.exec(t);
      const k = m ? keyOf(m[1]) : null;
      if (!m || (!k && last && !/^[A-Za-z][A-Za-z0-9 ()\/&.-]{0,39}$/.test(m[1]))) {
        /* a line that is not "Label: value" continues the value above it */
        if (last) { last.value = squash(last.value + ' ' + t); if (last.key) cur.values[last.key] = last.value; else if (last.unknown) last.unknown[1] = last.value; return; }
        problems.push('Line ' + line + ' is not “Label: value” and was not read: ' + U.trunc(t, 80));
        return;
      }
      if (k === 'room_id') { cur = { line: line, values: {}, order: [], unknown: [] }; rooms.push(cur); }
      if (!cur) { problems.push('Line ' + line + ' comes before any “Room:” line and was not read: ' + U.trunc(t, 80)); return; }
      const v = squash(m[2]);
      last = { key: k, label: squash(m[1]), value: v, line: line };
      cur.order.push(last);
      if (!k) { last.unknown = [last.label, v]; cur.unknown.push(last.unknown); return; }
      if (cur.values[k] !== undefined && k !== 'room_id') problems.push('Line ' + line + ': “' + last.label + '” appears twice for ' + cur.values.room_id + '; the later value is used');
      cur.values[k] = v;
    });
    if (!rooms.length && !problems.length) problems.push('Nothing to read: paste a room record that starts with a “Room:” line.');
    else if (!rooms.length) problems.unshift('No “Room:” line was found. Each room record must start with one.');
    rooms.forEach(function (r) { r.id = squash(r.values.room_id); r.devices = RP.devices(r.values); });
    return { rooms: rooms, problems: problems };
  };
  /* "A : 1; B : 2" → [[label, value]]; an item without a label keeps an empty label */
  RP.pairs = function (v) {
    if (nothing(v)) return [];
    return String(v).split(/\s*;\s*/).filter(function (x) { return !nothing(x); }).map(function (x) {
      const i = x.indexOf(':');
      return i < 0 ? ['', squash(x)] : [squash(x.slice(0, i)), squash(x.slice(i + 1))];
    }).filter(function (p) { return !nothing(p[1]); });
  };
  const list = function (v) { return nothing(v) ? [] : String(v).split(/\s*;\s*/).map(squash).filter(function (x) { return !nothing(x); }); };
  /* "Poly Studio E60" → manufacturer + model, when the text starts with a known manufacturer; otherwise the model is the text */
  function identity(text) {
    const p = I() && I().parseListing ? I().parseListing(text) : null;
    return p ? { manufacturer: p.manufacturer, model: p.model } : { manufacturer: '', model: squash(text) };
  }
  /* The devices a record names: [{ kind, name, text, manufacturer, model, serial, ip, from: [labels], unfit: [] }] */
  RP.devices = function (v) {
    const out = [];
    const take = function (pairs, want) {   /* the first unused pair whose label is `want` (case and spaces ignored) */
      const w = label(want);
      const p = pairs.find(function (x) { return !x.used && label(x[0]) === w; });
      if (p) p.used = true;
      return p ? p[1] : '';
    };
    const ips = RP.pairs(v.device_ips), ctlSerials = RP.pairs(v.ctl_serials), ctlIps = RP.pairs(v.ctl_ips);
    /* the room computer */
    const pcIp = take(ips, 'computer') || take(ips, 'pc') || take(ips, 'room computer');
    if (!nothing(v.platform) || !nothing(v.pc_serial) || pcIp) {
      const id = !nothing(v.platform) ? identity(v.platform) : { manufacturer: '', model: '' };
      /* "Lenovo Windows PC" names the maker and the kind of machine, not its model: only the maker is used */
      out.push({ kind: 'computer', name: 'Room computer', text: nothing(v.platform) ? '' : v.platform, manufacturer: id.manufacturer, model: '',
        serial: nothing(v.pc_serial) ? '' : squash(v.pc_serial), ip: pcIp });
    }
    list(v.camera).forEach(function (c) { const id = identity(c); out.push({ kind: 'camera', name: 'Camera', text: c, manufacturer: id.manufacturer, model: id.model, serial: '', ip: '' }); });
    list(v.audio).forEach(function (c) { const id = identity(c); out.push({ kind: 'audio', name: 'Audio / DSP', text: c, manufacturer: id.manufacturer, model: id.model, serial: '', ip: '' }); });
    /* controllers: by name, each name's serial and IP taken in order from the serial and IP lists */
    const names = list(v.controllers);
    ctlSerials.concat(ctlIps).forEach(function (p) { if (p[0] && !names.some(function (n) { return label(n) === label(p[0]); }) && names.indexOf(p[0]) < 0) names.push(p[0]); });
    names.forEach(function (n) {
      const id = identity(n);
      out.push({ kind: 'controller', name: 'Controller', text: n, manufacturer: id.manufacturer, model: id.model, serial: take(ctlSerials, n), ip: take(ctlIps, n) });
    });
    /* an unnamed serial or IP belongs to the one controller when there is exactly one */
    const ctls = out.filter(function (d) { return d.kind === 'controller'; });
    const ctlIp = take(ips, 'controller') || take(ips, 'controllers');
    if (ctls.length === 1) {
      const c = ctls[0], free = function (arr) { const p = arr.find(function (x) { return !x.used && !x[0]; }); if (p) p.used = true; return p ? p[1] : ''; };
      if (!c.serial) c.serial = free(ctlSerials);
      if (!c.ip) c.ip = free(ctlIps) || ctlIp;
      else if (ctlIp && ctlIp !== c.ip) c.unfit = ['Device IP addresses give the controller ' + ctlIp + ', Controller IPs give ' + c.ip];
    } else if (!ctls.length && ctlIp) out.push({ kind: 'controller', name: 'Controller', text: '', manufacturer: '', model: '', serial: '', ip: ctlIp });
    /* any other device the IP list names */
    ips.filter(function (p) { return !p.used; }).forEach(function (p) { out.push({ kind: 'other', name: p[0] || 'Device', text: p[0], manufacturer: '', model: '', serial: '', ip: p[1] }); });
    out.forEach(function (d) {
      d.unfit = d.unfit || [];
      if (d.ip && !R.ipValid(d.ip)) { d.unfit.push('IP address “' + d.ip + '” is not an IPv4 address: not used'); d.ip = ''; }
    });
    return out;
  };

  /* ------------------------------------------------------------------ finding the room */
  /* "EVR-NY20-MADRID", "EVR-20-MADRID", "20-Madrid" → { floor: '20', rest: 'MADRID' } */
  RP.canon = function (s) {
    let t = String(s == null ? '' : s).toUpperCase().trim().replace(/^EVR[\s_-]*/, '').replace(/^NY[\s_-]*/, '');
    const m = /^(\d{1,3})(?![\d])[\s_.-]*(.*)$/.exec(t);
    const compact = function (x) { return x.replace(/[^A-Z0-9]+/g, ''); };
    return m ? { floor: String(parseInt(m[1], 10)), rest: compact(m[2]) } : { floor: '', rest: compact(t) };
  };
  const alnum = function (s) { return String(s == null ? '' : s).toLowerCase().replace(/[^a-z0-9]+/g, ''); };
  /* the building an office line names: "New York - 55 East 52nd" → the building whose name holds "55east52nd" */
  RP.building = function (office) {
    if (nothing(office)) return { list: [] };
    const tail = alnum(String(office).split(/\s+[-–]\s+/).pop()), whole = alnum(office);
    const list = store.all('buildings').filter(function (b) {
      const n = alnum(b.name), id = alnum(b.identifier);
      return n && ((tail && (n.indexOf(tail) >= 0 || tail.indexOf(n) >= 0)) || n === whole || (id && (id === tail || id === whole)));
    });
    return { list: list };
  };
  /* rooms that are the room a record names: same floor number and the same name once prefixes and punctuation go */
  RP.findRoom = function (rec) {
    const c = RP.canon(rec.id), b = RP.building(rec.values.office);
    const floors = new Map(store.all('floors').map(function (f) { return [f.id, f]; }));
    const scope = b.list.length === 1 ? b.list[0].id : null;
    const hits = store.all('rooms').filter(function (r) {
      if (r.archived || (scope && r.building_id !== scope)) return false;
      const f = floors.get(r.floor_id), fn = f ? String(f.number).trim().replace(/^0+(?=\d)/, '') : '';
      const n = RP.canon(r.number);
      if (n.rest && n.rest === c.rest && (n.floor === c.floor || (!n.floor && fn === c.floor))) return true;
      return !!c.rest && !!r.name && alnum(r.name).toUpperCase() === c.rest && (!c.floor || fn === c.floor);
    });
    return { rooms: hits, building: scope ? b.list[0] : null, buildingNote: !nothing(rec.values.office) && b.list.length !== 1 ? (b.list.length ? 'Office “' + rec.values.office + '” fits more than one building' : 'Office “' + rec.values.office + '” does not match a building') : '' };
  };

  /* ------------------------------------------------------------------ matching devices */
  /* the inventory's categories for each kind of device the directory names; the first is used when a device is added */
  RP.KINDS = {
    computer: ['Room PC', 'Zoom Room appliance', 'Microsoft Teams Room appliance', 'Video conferencing codec', 'Room collaboration system'],
    camera: ['Camera', 'Room collaboration system'],
    audio: ['Microphone endpoint', 'DSP', 'Audio processor', 'Microphone processor', 'Ceiling microphone array', 'Loudspeaker', 'Room collaboration system'],
    controller: ['Touch panel'],
    other: []
  };
  const serialN = function (v) { return String(v || '').replace(/\s+/g, '').toUpperCase(); };
  const lc = function (v) { return squash(v).toLowerCase(); };
  const tight = function (v) { return String(v || '').toLowerCase().replace(/[^a-z0-9]+/g, ''); };
  const sameMaker = function (a, b) { return tight(a) === tight(b) || (tight(a) === 'poly' && tight(b) === 'polycom') || (tight(a) === 'polycom' && tight(b) === 'poly'); };
  const where = function (d) { const r = store.get('rooms', d.room_id); return d.code + (r ? ' in ' + R.roomLabel(r) : ' (no room)'); };
  RP.FIELDS = [['manufacturer', 'Manufacturer'], ['model', 'Model'], ['serial_number', 'Serial number'], ['ip_address', 'IP address']];
  const DEV_VALUE = { manufacturer: 'manufacturer', model: 'model', serial_number: 'serial', ip_address: 'ip' };
  const equal = function (k, a, b) {
    if (k === 'serial_number') return serialN(a) === serialN(b);
    if (k === 'manufacturer') return sameMaker(a, b);
    if (k === 'model') return tight(a) === tight(b);
    return lc(a) === lc(b);
  };
  /* one directory device against the room's devices (`claimed` = devices already matched to another directory device) */
  function matchDevice(dd, roomId, roomDevs, claimed, all) {
    const open = roomDevs.filter(function (d) { return !claimed.has(d.id); });
    const elsewhere = [];
    if (dd.serial) {
      const s = serialN(dd.serial);
      const here = open.filter(function (d) { return serialN(d.serial_number) === s; });
      if (here.length === 1) return { device: here[0], by: 'Serial number', strong: true };
      all.forEach(function (d) { if (d.room_id !== roomId && serialN(d.serial_number) === s) elsewhere.push('Serial number ' + dd.serial + ' is recorded on ' + where(d)); });
    }
    if (dd.ip) {
      const here = open.filter(function (d) { return lc(d.ip_address) === lc(dd.ip); });
      if (here.length === 1) return { device: here[0], by: 'IP address', strong: true, elsewhere: elsewhere };
      all.forEach(function (d) { if (d.room_id !== roomId && lc(d.ip_address) === lc(dd.ip)) elsewhere.push('IP address ' + dd.ip + ' is recorded on ' + where(d)); });
    }
    if (dd.model) {
      const here = open.filter(function (d) { return tight(d.model) === tight(dd.model) && (!dd.manufacturer || U.blank(d.manufacturer) || sameMaker(d.manufacturer, dd.manufacturer)); });
      if (here.length === 1) return { device: here[0], by: 'Manufacturer and model', strong: true, elsewhere: elsewhere };
      if (here.length > 1) return { several: here, by: 'Manufacturer and model', elsewhere: elsewhere };
    }
    const cats = RP.KINDS[dd.kind] || [];
    const kind = open.filter(function (d) { return cats.indexOf(d.category) >= 0 && (!dd.manufacturer || U.blank(d.manufacturer) || sameMaker(d.manufacturer, dd.manufacturer)); });
    /* a serial or IP the directory gives that the room's device of that kind does not have, and that is recorded
       elsewhere, is not this device */
    if (kind.length === 1 && !elsewhere.length) return { device: kind[0], by: 'Same kind of device' + (dd.manufacturer ? ' and manufacturer' : ''), strong: false };
    if (kind.length > 1) return { several: kind, by: 'Same kind of device', elsewhere: elsewhere };
    return { elsewhere: elsewhere };
  }

  /* ------------------------------------------------------------------ the review */
  /* the room's notes, when they are empty: the directory's identity of the room and what it says about it */
  RP.roomNote = function (rec) {
    const v = rec.values;
    return ['Room directory: ' + rec.id + (nothing(v.snapshot) ? '' : ' (snapshot ' + v.snapshot + ')'),
      nothing(v.system) ? '' : 'System: ' + v.system, nothing(v.notes) ? '' : v.notes].filter(Boolean).join('\n');
  };
  /* parsed: RP.parse result; opts.rooms: { index: roomId } chosen by hand; opts.room: the room the screen was opened from */
  RP.review = function (parsed, opts) {
    opts = opts || {};
    const chosen = opts.rooms || {};
    const all = store.all('devices').filter(function (d) { return !d.archived && !d.merged_into; });
    return parsed.rooms.map(function (rec, ix) {
      const found = RP.findRoom(rec);
      const out = { index: ix, rec: rec, found: found, notes: [], room: null, roomRows: [], devices: [], extra: [] };
      let roomId = chosen[ix];
      if (roomId === undefined && opts.room && parsed.rooms.length === 1) {
        roomId = opts.room;
        if (!found.rooms.some(function (r) { return r.id === opts.room; })) {
          const here = store.get('rooms', opts.room);
          out.notes.push({ tone: 'warn', text: rec.id + ' does not look like ' + R.roomLabel(here) + (found.rooms.length === 1 ? ': it fits ' + R.roomLabel(found.rooms[0]) : '') + '. Check the room before applying.' });
        }
      }
      if (roomId === undefined) roomId = found.rooms.length === 1 ? found.rooms[0].id : '';
      out.match = found.rooms.length === 1 && found.rooms[0].id === roomId ? 'auto' : chosen[ix] !== undefined || (opts.room && parsed.rooms.length === 1) ? 'chosen' : found.rooms.length ? 'several' : 'none';
      if (found.buildingNote) out.notes.push({ tone: 'info', text: found.buildingNote });
      const room = roomId ? store.get('rooms', roomId) : null;
      if (!room) {
        out.notes.push({ tone: found.rooms.length > 1 ? 'warn' : 'info', text: found.rooms.length > 1 ? 'More than one room fits ' + rec.id + ': choose one.' : 'No room in the inventory fits ' + rec.id + ': choose one, or leave it.' });
        return out;
      }
      out.room = room;
      const v = rec.values;
      /* room fields */
      const roomRow = function (k, lbl, val, inferred, basis) {
        if (nothing(val)) return;
        const cur = room[k];
        const st = U.blank(cur) ? 'fill' : (k === 'notes' ? (String(cur).indexOf(rec.id) >= 0 ? 'same' : 'kept') : lc(cur) === lc(val) ? 'same' : 'different');
        out.roomRows.push({ key: 'room:' + k, field: k, label: lbl, value: val, current: cur || '', status: st, inferred: !!inferred, basis: basis || '' });
      };
      roomRow('camera_config', 'Camera configuration', list(v.camera).join('; '));
      const zoom = !nothing(v.zoom) && !/\bnot\b|no zoom/i.test(v.zoom);
      if (zoom) roomRow('conferencing_platform', 'Conferencing platform', 'Zoom Rooms', true, 'The record reports a Zoom status (“' + v.zoom + '”)');
      roomRow('notes', 'Notes', RP.roomNote(rec));
      /* devices */
      const roomDevs = R.roomAssets(room.id);
      const claimed = new Set();
      rec.devices.forEach(function (dd, di) {
        const m = matchDevice(dd, room.id, roomDevs, claimed, all);
        const row = { key: 'dev:' + di, dd: dd, by: m.by || '', elsewhere: m.elsewhere || [], fields: [], status: '', device: null, several: m.several || null };
        if (m.device) {
          claimed.add(m.device.id);
          row.device = m.device; row.status = 'matched'; row.strong = m.strong;
          RP.FIELDS.forEach(function (f) {
            const val = dd[DEV_VALUE[f[0]]];
            if (U.blank(val)) return;
            const cur = m.device[f[0]];
            const st = U.blank(cur) ? 'fill' : equal(f[0], cur, val) ? 'same' : 'different';
            row.fields.push({ key: 'dev:' + di + ':' + f[0], field: f[0], label: f[1], value: val, current: cur || '', status: st, inferred: !m.strong });
          });
          /* an identifier recorded on another device must not be filled in here as well */
          row.fields.forEach(function (f) {
            if (f.status !== 'fill' || (f.field !== 'serial_number' && f.field !== 'ip_address')) return;
            const other = all.find(function (d) { return d.id !== m.device.id && (f.field === 'serial_number' ? serialN(d.serial_number) === serialN(f.value) : lc(d.ip_address) === lc(f.value)); });
            if (other) { f.status = 'blocked'; f.why = 'already recorded on ' + where(other); }
          });
        } else if (m.several) row.status = 'several';
        else row.status = 'missing';
        out.devices.push(row);
      });
      /* devices of the kinds the directory reports that it does not name — for information */
      const kinds = U.uniq(rec.devices.map(function (d) { return d.kind; }));
      const cats = U.uniq([].concat.apply([], kinds.map(function (k) { return RP.KINDS[k] || []; })));
      out.extra = roomDevs.filter(function (d) { return !claimed.has(d.id) && cats.indexOf(d.category) >= 0 && !out.devices.some(function (r) { return r.several && r.several.indexOf(d) >= 0; }); });
      return out;
    });
  };
  /* which rows are ticked by default: values read from the record, filled where the inventory is empty. Inferred values,
     and devices to add, start unticked. */
  RP.defaults = function (review) {
    const on = {};
    review.forEach(function (b) {
      if (!b.room) return;
      b.roomRows.forEach(function (r) { if (r.status === 'fill' && !r.inferred) on[b.index + '|' + r.key] = true; });
      b.devices.forEach(function (d) { d.fields.forEach(function (f) { if (f.status === 'fill' && !f.inferred) on[b.index + '|' + f.key] = true; }); });
    });
    return on;
  };
  RP.counts = function (review, on) {
    const c = { rooms: 0, matchedRooms: 0, fills: 0, ticked: 0, different: 0, missing: 0, several: 0, adds: 0, elsewhere: 0 };
    review.forEach(function (b) {
      c.rooms++;
      if (!b.room) return;
      c.matchedRooms++;
      const tick = function (k) { return !!on[b.index + '|' + k]; };
      b.roomRows.forEach(function (r) { if (r.status === 'fill') { c.fills++; if (tick(r.key)) c.ticked++; } if (r.status === 'different') c.different++; });
      b.devices.forEach(function (d) {
        d.fields.forEach(function (f) { if (f.status === 'fill') { c.fills++; if (tick(f.key)) c.ticked++; } if (f.status === 'different' || f.status === 'blocked') c.different++; });
        if (d.status === 'missing') { c.missing++; if (tick('add:' + d.key)) c.adds++; }
        if (d.status === 'several') c.several++;
        if (d.elsewhere.length) c.elsewhere++;
      });
    });
    return c;
  };

  /* ------------------------------------------------------------------ apply */
  /* The review is made again from the pasted text against the records as they are now, so only what would be shown now
     is written; a value filled in meanwhile (another tab, a synchronisation) is not overwritten. */
  RP.apply = function (parsed, opts, on) {
    if (store.readOnly) throw new Error('This account has read-only access.');
    const review = RP.review(parsed, opts);
    const done = { rooms: 0, roomFields: 0, devices: 0, deviceFields: 0, added: 0, different: 0 };
    review.forEach(function (b) {
      if (!b.room) return;
      const tick = function (k) { return !!on[b.index + '|' + k]; };
      const patch = {};
      b.roomRows.forEach(function (r) { if (r.status === 'fill' && tick(r.key)) patch[r.field] = r.value; if (r.status === 'different') done.different++; });
      let n = 0;
      if (Object.keys(patch).length) { store.update('rooms', b.room.id, patch); done.roomFields += Object.keys(patch).length; n += Object.keys(patch).length; }
      b.devices.forEach(function (d) {
        d.fields.forEach(function (f) { if (f.status === 'different' || f.status === 'blocked') done.different++; });
        if (d.device) {
          const dp = {};
          d.fields.forEach(function (f) { if (f.status === 'fill' && tick(f.key)) dp[f.field] = f.value; });
          if (Object.keys(dp).length) { I().update(store.get('devices', d.device.id), dp, 'directory'); done.devices++; done.deviceFields += Object.keys(dp).length; n += Object.keys(dp).length; }
        } else if (d.status === 'missing' && tick('add:' + d.key)) {
          const dd = d.dd, cat = (RP.KINDS[dd.kind] || [])[0];
          const values = { category: cat ? I().ensureCategory(cat) : 'Other', manufacturer: dd.manufacturer, model: dd.model, serial_number: dd.serial, ip_address: dd.ip,
            presence: 'listed', listed_text: 'Room directory ' + b.rec.id + ': ' + dd.name + (dd.text ? ' — ' + dd.text : ''),
            notes: 'Named by the room directory (' + b.rec.id + (nothing(b.rec.values.snapshot) ? '' : ', snapshot ' + b.rec.values.snapshot) + '); not yet seen in the room.' };
          if (!cat) values.custom_category = dd.name;
          const src = {}; ['category', 'manufacturer', 'model', 'serial_number', 'ip_address'].forEach(function (k) { if (!U.blank(values[k])) src[k] = 'directory'; }); src.notes = 'directory';
          I().create(b.room, values, src, { silent: true });
          done.added++; n++;
        }
      });
      if (n) done.rooms++;
      store.log({ action: 'imported', entity_type: 'rooms', entity_id: b.room.id, entity_code: b.room.code, room_id: b.room.id, floor_id: b.room.floor_id, building_id: b.room.building_id,
        summary: 'Room directory record ' + b.rec.id + (nothing(b.rec.values.snapshot) ? '' : ' (snapshot ' + b.rec.values.snapshot + ')') + ' compared with ' + R.roomLabel(b.room) + ': ' +
          U.plural(Object.keys(patch).length, 'room field') + ' and ' + U.plural(b.devices.reduce(function (s, d) { return s + d.fields.filter(function (f) { return f.status === 'fill' && tick(f.key) && d.device; }).length; }, 0), 'device field') + ' filled in, ' +
          U.plural(b.devices.filter(function (d) { return d.status === 'missing' && tick('add:' + d.key); }).length, 'device') + ' listed' });
    });
    return done;
  };

  /* ------------------------------------------------------------------ screen */
  /* opts.room: open from a room — a single pasted record is set against that room */
  RP.open = function (opts) {
    opts = opts || {};
    const h = EV.h, ui = EV.ui;
    const st = { text: '', parsed: null, review: null, on: {}, rooms: {}, done: null, error: '', busy: false };
    const fromRoom = opts.room ? opts.room.id : null;
    const check = function () {
      st.error = ''; st.done = null;
      st.parsed = RP.parse(st.text);
      st.rooms = {};
      st.review = RP.review(st.parsed, { room: fromRoom });
      st.on = RP.defaults(st.review);
    };
    const redo = function () { const keep = st.on; st.review = RP.review(st.parsed, { room: fromRoom, rooms: st.rooms }); const d = RP.defaults(st.review); Object.keys(keep).forEach(function (k) { d[k] = keep[k]; }); st.on = d; };
    const tone = { fill: 'accent', same: 'ok', different: 'warn', kept: 'muted', blocked: 'danger' };
    const word = { fill: 'Fill in', same: 'Same', different: 'Different — kept', kept: 'Already set — kept', blocked: 'Not filled' };
    const sw = function (b, k, disabled) {
      const id = b.index + '|' + k;
      return ui.toggle(!!st.on[id], { disabled: disabled || store.readOnly, onchange: function (v) { if (v) st.on[id] = true; else delete st.on[id]; } });
    };
    const valueRow = function (b, r) {
      return h('div.row', { key: r.key },
        h('span.row-main', null, h('span.row-title', null, r.label),
          h('span.row-sub', null, 'Directory: ' + r.value),
          h('span.row-sub', null, 'Inventory: ' + (U.blank(r.current) ? '(empty)' : r.current)),
          r.inferred ? h('span.row-sub', null, r.basis ? 'Inferred — ' + r.basis + '. Tick to use it.' : 'Matched on the kind of device only — tick to use it.') : null,
          r.why ? h('span.row-sub', null, 'Not filled: ' + r.why) : null),
        h('span.row-right', null, r.status === 'fill' ? sw(b, r.key) : ui.chip(word[r.status], tone[r.status])));
    };
    const roomOptions = function (b) {
      const ids = b.found.rooms.map(function (r) { return r.id; });
      const rest = store.all('rooms').filter(function (r) { return !r.archived && ids.indexOf(r.id) < 0; });
      const lab = function (r) { const f = store.get('floors', r.floor_id) || {}, bd = store.get('buildings', r.building_id) || {}; return R.roomLabel(r) + ' · ' + [bd.name, f.number ? 'Floor ' + f.number : ''].filter(Boolean).join(' · '); };
      return b.found.rooms.map(function (r) { return [r.id, lab(r)]; }).concat(U.sortBy(rest, function (r) { return lab(r); }).map(function (r) { return [r.id, lab(r)]; }));
    };
    const block = function (b) {
      const v = b.rec.values, c = RP.counts([b], st.on);
      return h('section.stack', { key: 'b' + b.index },
        ui.label(b.rec.id || '(no room ID)', b.room ? ui.chip(b.match === 'auto' ? 'Room found' : 'Room chosen', b.match === 'auto' ? 'ok' : 'accent') : ui.chip('No room', 'warn')),
        h('div.kv-list', null,
          ui.kv('Inventory room', ui.select(b.room ? b.room.id : '', roomOptions(b), { placeholder: 'Choose the room…', aria: 'Inventory room for ' + b.rec.id,
            onchange: function (val) { st.rooms[b.index] = val; redo(); } })),
          !nothing(v.office) ? ui.kv('Office', v.office) : null,
          !nothing(v.snapshot) ? ui.kv('Snapshot', v.snapshot) : null,
          ['health', 'zoom', 'issue', 'system'].filter(function (k) { return !nothing(v[k]); }).map(function (k) {
            return ui.kv({ health: 'Reported health', zoom: 'Zoom status', issue: 'Issue', system: 'System' }[k], v[k], { key: k });
          })),
        b.notes.map(function (n, i) { return ui.note(n.tone, n.text, { key: 'n' + i }); }),
        b.rec.unknown.length ? ui.note('info', 'Lines not used: ' + b.rec.unknown.map(function (u) { return u[0] + ': ' + u[1]; }).join(' · '), { key: 'u' }) : null,
        b.room ? [
          b.roomRows.length ? h('div.stack', { key: 'rr' }, ui.label('Room details'), h('div.list', null, b.roomRows.map(function (r) { return valueRow(b, r); }))) : null,
          h('div.stack', { key: 'dv' }, ui.label('Devices the directory names', h('span.count', null, String(b.devices.length))),
            h('div.list', null, b.devices.map(function (d) {
              const title = d.dd.name + (d.dd.text ? ': ' + d.dd.text : '');
              const ids = [d.dd.serial ? 'Serial ' + d.dd.serial : '', d.dd.ip ? 'IP ' + d.dd.ip : ''].filter(Boolean).join(' · ');
              const head = h('div.row', { key: d.key },
                h('span.row-main', null, h('span.row-title', null, title), ids ? h('span.row-sub', null, ids) : null,
                  d.device ? h('span.row-sub', null, 'Matched ' + d.device.code + ' — ' + R.deviceLabel(d.device) + ' (' + d.by.toLowerCase() + ')') : null,
                  d.several ? h('span.row-sub', null, 'Fits ' + d.several.length + ' devices (' + d.several.map(function (x) { return x.code; }).join(', ') + '): nothing is filled in') : null,
                  d.status === 'missing' ? h('span.row-sub', null, 'Not in this room’s inventory. Tick to add it as “Listed — not yet seen”.') : null,
                  d.elsewhere.map(function (e, i) { return h('span.row-sub', { key: 'e' + i }, e); }),
                  (d.dd.unfit || []).map(function (e, i) { return h('span.row-sub', { key: 'u' + i }, e); })),
                h('span.row-right', null, d.status === 'missing' ? sw(b, 'add:' + d.key) : ui.chip(d.status === 'matched' ? (d.strong ? 'Matched' : 'Matched by kind') : 'Several', d.status === 'matched' ? (d.strong ? 'ok' : 'accent') : 'warn')));
              return [head].concat(d.fields.map(function (f) { return valueRow(b, Object.assign({}, f, { label: '↳ ' + f.label })); }));
            }))),
          b.extra.length ? ui.note('info', 'Also in this room, of the kinds the directory reports but not named by it: ' + b.extra.map(function (d) { return d.code + ' ' + R.deviceLabel(d); }).join('; ') + '.', { key: 'x', title: 'Not in the directory record' }) : null,
          c.different ? ui.note('warn', U.plural(c.different, 'value') + ' differ' + (c.different === 1 ? 's' : '') + ' from the inventory. Nothing is overwritten: check them in the room.', { key: 'd' }) : null
        ] : null);
    };
    const sheet = ui.openSheet({
      title: 'Paste from room directory', sub: opts.room ? R.roomLabel(opts.room) : 'One room record or several, as copied from the directory', size: 'wide',
      render: function () {
        const c = st.review ? RP.counts(st.review, st.on) : null;
        return h('div.stack', null,
          store.readOnly ? ui.note('warn', 'This account has read-only access: a record can be checked here, but nothing can be filled in.') : null,
          st.done ? ui.note('ok', 'Filled in ' + U.plural(st.done.roomFields, 'room field') + ' and ' + U.plural(st.done.deviceFields, 'device field') + ' on ' + U.plural(st.done.devices, 'device') +
            (st.done.added ? '; added ' + U.plural(st.done.added, 'listed device') : '') + '. ' + (st.done.different ? U.plural(st.done.different, 'difference') + ' left as recorded.' : ''), { title: 'Applied' }) : null,
          st.error ? ui.note('danger', st.error, { title: 'Not applied' }) : null,
          st.done ? null : [
            ui.field('Room record', ui.textarea(st.text, { rows: st.review ? 4 : 12, id: 'room-paste-text', ph: 'Room: …\nOffice: …\nCamera: …\nController(s): …',
              oninput: function (val) { st.text = val; } }), { key: 'f', hint: 'Copy the room’s record from the directory and paste it here. Several rooms can be pasted at once; each starts with its “Room:” line.' }),
            h('div.btn-row', { key: 'c' }, ui.btn(st.review ? 'Check again' : 'Check', { kind: st.review ? 'secondary' : 'primary', icon: 'search', id: 'room-paste-check', disabled: U.blank(st.text), onclick: check }))
          ],
          st.parsed && st.parsed.problems.length && !st.done ? ui.note('warn', st.parsed.problems.join(' '), { key: 'p' }) : null,
          c && !st.done ? h('div.tiles', { key: 't' },
            ui.stat({ key: 'r', label: 'Rooms', value: c.matchedRooms + ' / ' + c.rooms, sub: 'found in the inventory' }),
            ui.stat({ key: 'f', label: 'To fill in', value: c.ticked, tone: c.ticked ? 'accent' : null, sub: c.fills + ' empty fields the directory can fill' }),
            ui.stat({ key: 'd', label: 'Differences', value: c.different, tone: c.different ? 'warn' : null, sub: 'kept as recorded' }),
            ui.stat({ key: 'm', label: 'Not in the inventory', value: c.missing, tone: c.missing ? 'warn' : null, sub: c.adds + ' ticked to add as listed' })) : null,
          st.review && !st.done ? st.review.map(block) : null);
      },
      footer: function () {
        const c = st.review ? RP.counts(st.review, st.on) : null;
        const n = c ? c.ticked + c.adds : 0;
        return [h('span.grow', { key: 'g' }),
          ui.btn(st.done ? 'Done' : 'Cancel', { key: 'x', kind: st.done ? 'primary' : 'ghost', onclick: function () { ui.closeSheet(sheet); } }),
          c && !st.done ? ui.btn(st.busy ? 'Applying…' : n ? 'Apply ' + U.plural(n, 'change') : 'Nothing ticked', { key: 'a', kind: 'primary', icon: 'check', id: 'room-paste-go', disabled: st.busy || !n || store.readOnly, onclick: function () {
            if (st.busy || st.done) return;
            st.busy = true;
            try { st.done = RP.apply(st.parsed, { room: fromRoom, rooms: st.rooms }, st.on); EV.toast('Room directory record applied', 'ok'); }
            catch (err) { st.error = (err && err.message) || String(err); }
            st.busy = false;
          } }) : null];
      }
    });
    return sheet;
  };
})();
