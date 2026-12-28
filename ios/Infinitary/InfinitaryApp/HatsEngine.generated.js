var PhoneHatsEngine = (function(exports) {
  "use strict";
  function getEnumValues(entries) {
    const numericValues = Object.values(entries).filter((v2) => typeof v2 === "number");
    const values = Object.entries(entries).filter(([k, _2]) => numericValues.indexOf(+k) === -1).map(([_2, v2]) => v2);
    return values;
  }
  function joinValues(array2, separator = "|") {
    return array2.map((val) => stringifyPrimitive(val)).join(separator);
  }
  function jsonStringifyReplacer(_2, value) {
    if (typeof value === "bigint")
      return value.toString();
    return value;
  }
  class Cached {
    constructor(getter) {
      this._getter = getter;
      this._value = void 0;
    }
    get value() {
      const getter = this._getter;
      if (getter !== void 0) {
        this._value = getter();
        this._getter = void 0;
      }
      return this._value;
    }
  }
  function cached(getter) {
    return new Cached(getter);
  }
  function nullish(input) {
    return input === null || input === void 0;
  }
  function cleanRegex(source) {
    const start = source.startsWith("^") ? 1 : 0;
    const end = source.endsWith("$") ? source.length - 1 : source.length;
    return source.slice(start, end);
  }
  function floatSafeRemainder(val, step2) {
    const ratio = val / step2;
    const roundedRatio = Math.round(ratio);
    const tolerance = 4 * Number.EPSILON * Math.max(Math.abs(ratio), 1);
    if (Math.abs(ratio - roundedRatio) < tolerance)
      return 0;
    return ratio - roundedRatio;
  }
  function assignProp(target, prop, value) {
    Object.defineProperty(target, prop, {
      value,
      writable: true,
      enumerable: true,
      configurable: true
    });
  }
  function rawShape(def) {
    const desc = Object.getOwnPropertyDescriptor(def, "shape");
    return desc?.get ? desc.get.raw : desc?.value;
  }
  function sourceShape(schema) {
    return rawShape(schema._zod.def) ?? schema._zod.def.shape;
  }
  function deferProp(target, key, getter) {
    Object.defineProperty(target, key, {
      get() {
        const value = getter();
        assignProp(this, key, value);
        return value;
      },
      enumerable: true,
      configurable: true
    });
  }
  function putProp(target, key, value) {
    if (key in target)
      assignProp(target, key, value);
    else
      target[key] = value;
  }
  function mirrorShape(target, source, keys2, wrap) {
    const raw = sourceShape(source);
    for (const key of keys2) {
      const desc = Object.getOwnPropertyDescriptor(raw, key);
      if (!desc.enumerable)
        continue;
      if (desc.get) {
        deferProp(target, key, () => {
          const value = source._zod.def.shape[key];
          return wrap ? wrap(value, key) : value;
        });
      } else
        putProp(target, key, wrap ? wrap(desc.value, key) : desc.value);
    }
  }
  function mirrorProps(target, source) {
    for (const key of Reflect.ownKeys(source)) {
      const desc = Object.getOwnPropertyDescriptor(source, key);
      if (!desc.enumerable)
        continue;
      if (desc.get)
        deferProp(target, key, () => source[key]);
      else
        putProp(target, key, desc.value);
    }
  }
  function mergeDefs(...defs) {
    const mergedDescriptors = {};
    for (const def of defs) {
      const descriptors = Object.getOwnPropertyDescriptors(def);
      Object.assign(mergedDescriptors, descriptors);
    }
    return Object.defineProperties({}, mergedDescriptors);
  }
  function esc(str) {
    return JSON.stringify(str);
  }
  const captureStackTrace = "captureStackTrace" in Error ? Error.captureStackTrace : (..._args) => {
  };
  function isObject$1(data) {
    return typeof data === "object" && data !== null && !Array.isArray(data);
  }
  const allowsEval = /* @__PURE__ */ cached(() => {
    if (globalConfig.jitless) {
      return false;
    }
    if (typeof navigator !== "undefined" && navigator?.userAgent?.includes("Cloudflare")) {
      return false;
    }
    try {
      const F = Function;
      new F("");
      return true;
    } catch (_2) {
      return false;
    }
  });
  function isPlainObject(o2) {
    if (isObject$1(o2) === false)
      return false;
    const ctor = o2.constructor;
    if (ctor === void 0)
      return true;
    if (typeof ctor !== "function")
      return true;
    const prot = ctor.prototype;
    if (isObject$1(prot) === false)
      return false;
    if (Object.prototype.hasOwnProperty.call(prot, "isPrototypeOf") === false) {
      return false;
    }
    return true;
  }
  function shallowClone(o2) {
    if (isPlainObject(o2))
      return { ...o2 };
    if (Array.isArray(o2))
      return [...o2];
    if (o2 instanceof Map)
      return new Map(o2);
    if (o2 instanceof Set)
      return new Set(o2);
    return o2;
  }
  const propertyKeyTypes = /* @__PURE__ */ new Set(["string", "number", "symbol"]);
  function escapeRegex(str) {
    return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }
  function clone(inst, def, params) {
    const cl = new inst._zod.constr(def ?? inst._zod.def);
    if (!def || params?.parent)
      cl._zod.parent = inst;
    return cl;
  }
  function normalizeParams(_params) {
    const params = _params;
    if (!params)
      return {};
    if (typeof params === "string")
      return { error: () => params };
    if (params?.message !== void 0) {
      if (params?.error !== void 0)
        throw new Error("Cannot specify both `message` and `error` params");
      params.error = params.message;
    }
    delete params.message;
    if (typeof params.error === "string")
      return { ...params, error: () => params.error };
    return params;
  }
  function stringifyPrimitive(value) {
    if (typeof value === "bigint")
      return value.toString() + "n";
    if (typeof value === "string")
      return `"${value}"`;
    return `${value}`;
  }
  function optionalKeys(shape) {
    return Object.keys(shape).filter((k) => {
      return shape[k]._zod.optin !== void 0 && shape[k]._zod.optout === "optional";
    });
  }
  const NUMBER_FORMAT_RANGES = /* @__PURE__ */ (() => ({
    safeint: [Number.MIN_SAFE_INTEGER, Number.MAX_SAFE_INTEGER],
    int32: [-2147483648, 2147483647],
    uint32: [0, 4294967295],
    float32: [-34028234663852886e22, 34028234663852886e22],
    float64: [-Number.MAX_VALUE, Number.MAX_VALUE]
  }))();
  const BIGINT_FORMAT_RANGES = {
    int64: [/* @__PURE__ */ BigInt("-9223372036854775808"), /* @__PURE__ */ BigInt("9223372036854775807")],
    uint64: [/* @__PURE__ */ BigInt(0), /* @__PURE__ */ BigInt("18446744073709551615")]
  };
  function pick(schema, mask) {
    const currDef = schema._zod.def;
    const checks = currDef.checks;
    const hasChecks = checks && checks.length > 0;
    if (hasChecks) {
      throw new Error(".pick() cannot be used on object schemas containing refinements");
    }
    const newShape = {};
    mirrorShape(newShape, schema, maskedKeys(schema, mask));
    return clone(schema, mergeDefs(currDef, { shape: newShape, checks: [] }));
  }
  function maskedKeys(schema, mask) {
    const raw = sourceShape(schema);
    const keys2 = [];
    for (const key of Reflect.ownKeys(mask)) {
      if (!Object.getOwnPropertyDescriptor(raw, key)?.enumerable) {
        throw new Error(`Unrecognized key: "${String(key)}"`);
      }
      if (mask[key])
        keys2.push(key);
    }
    return keys2;
  }
  function omit(schema, mask) {
    const currDef = schema._zod.def;
    const checks = currDef.checks;
    const hasChecks = checks && checks.length > 0;
    if (hasChecks) {
      throw new Error(".omit() cannot be used on object schemas containing refinements");
    }
    const omitted = new Set(maskedKeys(schema, mask));
    const newShape = {};
    mirrorShape(newShape, schema, Reflect.ownKeys(sourceShape(schema)).filter((key) => !omitted.has(key)));
    return clone(schema, mergeDefs(currDef, { shape: newShape, checks: [] }));
  }
  function extend(schema, shape) {
    if (!isPlainObject(shape)) {
      throw new Error("Invalid input to extend: expected a plain object");
    }
    const checks = schema._zod.def.checks;
    const hasChecks = checks && checks.length > 0;
    if (hasChecks) {
      const existingShape = sourceShape(schema);
      for (const key of Reflect.ownKeys(shape)) {
        if (Object.getOwnPropertyDescriptor(existingShape, key) !== void 0) {
          throw new Error("Cannot overwrite keys on object schemas containing refinements. Use `.safeExtend()` instead.");
        }
      }
    }
    return clone(schema, mergeDefs(schema._zod.def, { shape: extended(schema, shape) }));
  }
  function extended(schema, shape) {
    const newShape = {};
    mirrorShape(newShape, schema, Reflect.ownKeys(sourceShape(schema)));
    mirrorProps(newShape, shape);
    return newShape;
  }
  function safeExtend(schema, shape) {
    if (!isPlainObject(shape)) {
      throw new Error("Invalid input to safeExtend: expected a plain object");
    }
    return clone(schema, mergeDefs(schema._zod.def, { shape: extended(schema, shape) }));
  }
  function merge(a2, b2) {
    if (!b2?._zod?.def) {
      throw new Error("Invalid input to merge: expected an object schema. To merge a plain shape, use `.extend()`.");
    }
    if (a2._zod.def.checks?.length) {
      throw new Error(".merge() cannot be used on object schemas containing refinements. Use .safeExtend() instead.");
    }
    const newShape = {};
    mirrorShape(newShape, a2, Reflect.ownKeys(sourceShape(a2)));
    mirrorShape(newShape, b2, Reflect.ownKeys(sourceShape(b2)));
    const def = mergeDefs(a2._zod.def, {
      shape: newShape,
      get catchall() {
        return b2._zod.def.catchall;
      },
      checks: b2._zod.def.checks ?? []
    });
    return clone(a2, def);
  }
  function partial(Class, schema, mask, name = "partial") {
    const currDef = schema._zod.def;
    const checks = currDef.checks;
    const hasChecks = checks && checks.length > 0;
    if (hasChecks) {
      throw new Error(`.${name}() cannot be used on object schemas containing refinements`);
    }
    const selected = mask ? new Set(maskedKeys(schema, mask)) : void 0;
    const newShape = {};
    mirrorShape(newShape, schema, Reflect.ownKeys(sourceShape(schema)), Class && ((value, key) => selected && !selected.has(key) ? value : new Class({ type: "optional", innerType: value })));
    return clone(schema, mergeDefs(schema._zod.def, { shape: newShape, checks: [] }));
  }
  function required(Class, schema, mask) {
    const selected = mask ? new Set(maskedKeys(schema, mask)) : void 0;
    const newShape = {};
    mirrorShape(newShape, schema, Reflect.ownKeys(sourceShape(schema)), (value, key) => (
      // overwrite with non-optional
      selected && !selected.has(key) ? value : new Class({ type: "nonoptional", innerType: value })
    ));
    return clone(schema, mergeDefs(schema._zod.def, { shape: newShape }));
  }
  function aborted(x2, startIndex = 0) {
    if (x2.aborted === true)
      return true;
    for (let i2 = startIndex; i2 < x2.issues.length; i2++) {
      if (x2.issues[i2]?.continue !== true) {
        return true;
      }
    }
    return false;
  }
  function explicitlyAborted(x2, startIndex = 0) {
    if (x2.aborted === true)
      return true;
    for (let i2 = startIndex; i2 < x2.issues.length; i2++) {
      if (x2.issues[i2]?.continue === false) {
        return true;
      }
    }
    return false;
  }
  function prefixIssues(path, issues) {
    return issues.map((iss) => {
      var _a2;
      (_a2 = iss).path ?? (_a2.path = []);
      iss.path.unshift(path);
      return iss;
    });
  }
  function unwrapMessage(message) {
    return typeof message === "string" ? message : message?.message;
  }
  function sizeCaps(defChecks) {
    const caps = [];
    for (const ch of defChecks ?? []) {
      const d2 = ch._zod.def;
      if (!/_(length|size)$|_equals$/.test(d2.check))
        break;
      const max = d2.maximum ?? d2.length ?? d2.size;
      if (max >= 0)
        caps.push([max, ch]);
    }
    return caps;
  }
  function attachSchema(issues, start, inst) {
    var _a2;
    for (let i2 = start; i2 < issues.length; i2++) {
      (_a2 = issues[i2]).schema ?? (_a2.schema = inst);
    }
  }
  function finalizeIssue(iss, ctx, config2) {
    var _a2;
    const traits = iss.inst?._zod?.traits;
    if (traits?.has("$ZodType")) {
      if (traits.has("$ZodCheck"))
        (_a2 = iss).schema ?? (_a2.schema = iss.inst);
      else
        iss.schema = iss.inst;
    }
    const schemaError = iss.schema !== iss.inst ? iss.schema?._zod.def?.error : void 0;
    const message = iss.message ? iss.message : unwrapMessage(iss.inst?._zod.def?.error?.(iss)) ?? unwrapMessage(schemaError?.(iss)) ?? unwrapMessage(ctx?.error?.(iss)) ?? unwrapMessage(config2.customError?.(iss)) ?? unwrapMessage(config2.localeError?.(iss)) ?? "Invalid input";
    const full = {};
    for (const k of Object.keys(iss)) {
      if (k === "inst" || k === "schema" || k === "continue" || k === "input" || k === "__proto__")
        continue;
      full[k] = iss[k];
    }
    full.path ?? (full.path = []);
    full.message = message;
    if (ctx?.reportInput) {
      full.input = iss.input;
    }
    return full;
  }
  const highSurrogate = /[\uD800-\uDBFF]/;
  function codePointLength(str) {
    const units = str.length;
    if (!highSurrogate.test(str))
      return units;
    let count = units;
    for (let i2 = 0; i2 < units - 1; i2++) {
      if ((str.charCodeAt(i2) & 64512) === 55296 && (str.charCodeAt(i2 + 1) & 64512) === 56320) {
        count--;
        i2++;
      }
    }
    return count;
  }
  function getLengthableOrigin(input) {
    if (Array.isArray(input))
      return "array";
    if (typeof input === "string")
      return "string";
    return "unknown";
  }
  function parsedType(data) {
    const t2 = typeof data;
    switch (t2) {
      case "number": {
        return Number.isNaN(data) ? "nan" : "number";
      }
      case "object": {
        if (data === null) {
          return "null";
        }
        if (Array.isArray(data)) {
          return "array";
        }
        const obj = data;
        if (obj && Object.getPrototypeOf(obj) !== Object.prototype && "constructor" in obj && obj.constructor) {
          return obj.constructor.name;
        }
      }
    }
    return t2;
  }
  function issue(...args) {
    const [iss, input, inst] = args;
    if (typeof iss === "string") {
      return {
        message: iss,
        code: "custom",
        input,
        inst
      };
    }
    return { ...iss };
  }
  function members(proto, table) {
    for (const key in table) {
      const desc = Object.getOwnPropertyDescriptor(table, key);
      if (desc.get)
        Object.defineProperty(proto, key, { ...desc, enumerable: false });
      else
        defineBound(proto, key, desc.value);
    }
  }
  function own(inst, key, value, enumerable = true) {
    Object.defineProperty(inst, key, { configurable: true, writable: true, enumerable, value });
    return value;
  }
  function hide(inst, key, value) {
    return own(inst, key, value, false);
  }
  function derived(computes, table) {
    for (const key in computes) {
      const compute = computes[key];
      Object.defineProperty(table, key, {
        configurable: true,
        enumerable: true,
        get() {
          return own(this, key, compute(this));
        },
        set(value) {
          own(this, key, value);
        }
      });
    }
    return table;
  }
  function defineBound(proto, key, fn) {
    Object.defineProperty(proto, key, {
      configurable: true,
      get() {
        return this == null ? fn : own(this, key, fn.bind(this));
      },
      set(value) {
        own(this, key, value);
      }
    });
  }
  function claim(inst, sentinel) {
    const proto = Object.getPrototypeOf(inst);
    return sentinel in proto ? void 0 : proto;
  }
  let installing;
  let broke = false;
  const breaker = {
    configurable: true,
    get() {
      broke = true;
      return void 0;
    }
  };
  function defineLazyInternal(inst, key, compute) {
    const proto = Object.getPrototypeOf(inst._zod);
    if (key in proto && installing !== inst._zod) {
      installing = void 0;
      return;
    }
    installing = inst._zod;
    Object.defineProperty(proto, key, {
      configurable: true,
      get() {
        Object.defineProperty(this, key, breaker);
        const outer = broke;
        broke = false;
        try {
          const value = compute(this);
          if (broke)
            delete this[key];
          else
            Object.defineProperty(this, key, { configurable: true, writable: true, value });
          broke = broke || outer;
          return value;
        } catch (err) {
          delete this[key];
          broke = broke || outer;
          throw err;
        }
      },
      set(value) {
        Object.defineProperty(this, key, { configurable: true, writable: true, value });
      }
    });
  }
  function installLazyProp(inst, key, make, enumerable) {
    const proto = claim(inst, key);
    if (!proto)
      return;
    Object.defineProperty(proto, key, {
      configurable: true,
      get() {
        const desc = { configurable: true, writable: true, enumerable, value: void 0 };
        Object.defineProperty(this, key, desc);
        desc.value = make(this);
        Object.defineProperty(this, key, desc);
        return desc.value;
      },
      set(value) {
        Object.defineProperty(this, key, { configurable: true, writable: true, enumerable, value });
      }
    });
  }
  const CONSTANT_CATCH = "~constantCatch";
  function constantCatch(value) {
    const fn = () => value;
    fn[CONSTANT_CATCH] = true;
    return fn;
  }
  var _a$1;
  const _zodDesc = { value: void 0, enumerable: false };
  let _E = "captureStackTrace" in Error ? Error : null;
  function newError(Definition) {
    const E = _E;
    if (E) {
      const saved = E.stackTraceLimit;
      if (typeof saved === "number") {
        try {
          E.stackTraceLimit = 0;
        } catch {
          _E = null;
          return new Definition();
        }
        try {
          return new Definition();
        } finally {
          E.stackTraceLimit = saved;
        }
      }
    }
    return new Definition();
  }
  function $constructor(name, initializer2, proto, params) {
    const zodProto = {};
    function Internals(def) {
      this.def = def;
      this.constr = _2;
      this.traits = /* @__PURE__ */ new Set();
    }
    Internals.prototype = zodProto;
    const protoMembers = proto;
    const initialized = protoMembers && /* @__PURE__ */ new WeakSet();
    function init(inst, def) {
      if (!inst._zod) {
        _zodDesc.value = new Internals(def);
        try {
          Object.defineProperty(inst, "_zod", _zodDesc);
        } finally {
          _zodDesc.value = void 0;
        }
      } else if (inst._zod.traits.has(name)) {
        return;
      }
      inst._zod.traits.add(name);
      initializer2(inst, def);
      if (initialized) {
        const own2 = Object.getPrototypeOf(inst);
        const ctorProto = inst._zod.constr.prototype;
        let up = own2;
        while (up && up !== ctorProto)
          up = Object.getPrototypeOf(up);
        const target = up ?? own2;
        if (!initialized.has(target)) {
          initialized.add(target);
          members(target, protoMembers);
        }
      }
      const proto2 = _2.prototype;
      for (const k in proto2) {
        if (!Object.prototype.hasOwnProperty.call(proto2, k))
          continue;
        if (!(k in inst)) {
          inst[k] = proto2[k].bind(inst);
        }
      }
    }
    const Parent = params?.Parent ?? Object;
    class Definition extends Parent {
    }
    Object.defineProperty(Definition, "name", { value: name });
    function _2(def) {
      const inst = params?.Parent ? newError(Definition) : this;
      init(inst, def);
      const deferred = inst._zod.deferred;
      if (deferred) {
        for (const fn of deferred) {
          fn();
        }
        inst._zod.deferred = void 0;
      }
      const pp = globalThis.__zod_globalConfig?.postProcessor;
      if (pp)
        pp(inst);
      return inst;
    }
    Object.defineProperty(_2, "init", { value: init });
    Object.defineProperty(_2, Symbol.hasInstance, {
      value: (inst) => {
        if (params?.Parent && inst instanceof params.Parent)
          return true;
        return inst?._zod?.traits?.has(name);
      }
    });
    Object.defineProperty(_2, "name", { value: name });
    return _2;
  }
  class $ZodAsyncError extends Error {
    constructor() {
      super(`Encountered Promise during synchronous parse. Use .parseAsync() instead.`);
    }
  }
  class $ZodEncodeError extends Error {
    constructor(name) {
      super(`Encountered unidirectional transform during encode: ${name}`);
      this.name = "ZodEncodeError";
    }
  }
  (_a$1 = globalThis).__zod_globalConfig ?? (_a$1.__zod_globalConfig = {});
  const globalConfig = globalThis.__zod_globalConfig;
  function config(newConfig) {
    if (newConfig)
      Object.assign(globalConfig, newConfig);
    return globalConfig;
  }
  function _getMessage() {
    const internals = this._zod;
    internals.message ?? (internals.message = JSON.stringify(internals.def, jsonStringifyReplacer, 2));
    return internals.message;
  }
  function _setMessage(value) {
    this._zod.message = value;
  }
  const _messageDesc = {
    get: _getMessage,
    set: _setMessage,
    enumerable: true,
    configurable: true
  };
  const _issuesDesc = { value: void 0, enumerable: false };
  const _installedToString = /* @__PURE__ */ new WeakSet([Object.prototype, Error.prototype]);
  const initializer$1 = (inst, def) => {
    inst.name = "$ZodError";
    _issuesDesc.value = def;
    Object.defineProperty(inst, "issues", _issuesDesc);
    _issuesDesc.value = void 0;
    Object.defineProperty(inst, "message", _messageDesc);
    const proto = Object.getPrototypeOf(inst);
    if (!_installedToString.has(proto)) {
      _installedToString.add(proto);
      Object.defineProperty(proto, "toString", {
        configurable: true,
        enumerable: false,
        get() {
          const value = () => this.message;
          Object.defineProperty(this, "toString", { value, configurable: true, writable: true });
          return value;
        },
        set(value) {
          Object.defineProperty(this, "toString", { value, configurable: true, writable: true });
        }
      });
    }
  };
  const $ZodError = $constructor("$ZodError", initializer$1);
  function node(obj, key, make) {
    if (!Object.prototype.hasOwnProperty.call(obj, key)) {
      if (key === "__proto__") {
        Object.defineProperty(obj, key, { value: make(), writable: true, enumerable: true, configurable: true });
      } else {
        obj[key] = make();
      }
    }
    return obj[key];
  }
  function flattenError(error2, mapper = (issue2) => issue2.message) {
    const fieldErrors = {};
    const formErrors = [];
    for (const sub of error2.issues) {
      if (sub.path.length > 0) {
        node(fieldErrors, sub.path[0], () => []).push(mapper(sub));
      } else {
        formErrors.push(mapper(sub));
      }
    }
    return { formErrors, fieldErrors };
  }
  function formatError(error2, mapper = (issue2) => issue2.message) {
    const fieldErrors = { _errors: [] };
    const processError = (error3, path = []) => {
      for (const issue2 of error3.issues) {
        if (issue2.code === "invalid_union" && issue2.errors.length) {
          issue2.errors.map((issues) => processError({ issues }, [...path, ...issue2.path]));
        } else if (issue2.code === "invalid_key") {
          processError({ issues: issue2.issues }, [...path, ...issue2.path]);
        } else if (issue2.code === "invalid_element") {
          processError({ issues: issue2.issues }, [...path, ...issue2.path]);
        } else {
          const fullpath = [...path, ...issue2.path];
          if (fullpath.length === 0) {
            fieldErrors._errors.push(mapper(issue2));
          } else {
            let curr = fieldErrors;
            let i2 = 0;
            while (i2 < fullpath.length) {
              const el = fullpath[i2];
              const terminal = i2 === fullpath.length - 1;
              if (el === "_errors") {
                if (terminal)
                  curr._errors.push(mapper(issue2));
                i2++;
                continue;
              }
              if (!Object.prototype.hasOwnProperty.call(curr, el)) {
                Object.defineProperty(curr, el, {
                  value: { _errors: [] },
                  enumerable: true,
                  writable: true,
                  configurable: true
                });
              }
              const node2 = curr[el];
              if (terminal) {
                node2._errors.push(mapper(issue2));
              }
              curr = node2;
              i2++;
            }
          }
        }
      }
    };
    processError(error2);
    return fieldErrors;
  }
  function finalizeParams(callee, params) {
    return { callee: params?.callee ?? callee, Err: params?.Err };
  }
  const _parse = (_Err) => {
    const fn = (schema, value, _ctx, _params) => {
      const ctx = _ctx ? { ..._ctx, async: false } : { async: false };
      const result = schema._zod.run({ value, issues: [] }, ctx);
      if (result instanceof Promise) {
        throw new $ZodAsyncError();
      }
      if (result.issues.length) {
        const e2 = new (_params?.Err ?? _Err)(result.issues.map((iss) => finalizeIssue(iss, ctx, config())));
        captureStackTrace(e2, _params?.callee ?? fn);
        throw e2;
      }
      return result.value;
    };
    return fn;
  };
  const _parseAsync = (_Err) => {
    const fn = async (schema, value, _ctx, params) => {
      const ctx = _ctx ? { ..._ctx, async: true } : { async: true };
      let result = schema._zod.run({ value, issues: [] }, ctx);
      if (result instanceof Promise)
        result = await result;
      if (result.issues.length) {
        const e2 = new (params?.Err ?? _Err)(result.issues.map((iss) => finalizeIssue(iss, ctx, config())));
        captureStackTrace(e2, params?.callee ?? fn);
        throw e2;
      }
      return result.value;
    };
    return fn;
  };
  const _safeParse = (_Err) => (schema, value, _ctx) => {
    const ctx = _ctx ? { ..._ctx, async: false } : { async: false };
    const result = schema._zod.run({ value, issues: [] }, ctx);
    if (result instanceof Promise) {
      throw new $ZodAsyncError();
    }
    return result.issues.length ? failure(_Err, result.issues, ctx) : { success: true, data: result.value };
  };
  function failure(Err, issues, ctx) {
    let error2;
    return {
      success: false,
      get error() {
        if (!error2) {
          error2 = new Err(issues.map((iss) => finalizeIssue(iss, ctx, config())));
          issues = void 0;
          ctx = void 0;
        }
        return error2;
      },
      set error(e2) {
        error2 = e2;
        issues = void 0;
        ctx = void 0;
      }
    };
  }
  const _safeParseAsync = (_Err) => async (schema, value, _ctx) => {
    const ctx = _ctx ? { ..._ctx, async: true } : { async: true };
    let result = schema._zod.run({ value, issues: [] }, ctx);
    if (result instanceof Promise)
      result = await result;
    return result.issues.length ? failure(_Err, result.issues, ctx) : { success: true, data: result.value };
  };
  const COMPILE_INVALID = /* @__PURE__ */ Symbol.for("zod.compile.invalid");
  const COMPILE_FALLBACK = /* @__PURE__ */ Symbol.for("zod.compile.fallback");
  const validate = ((schema, value, _ctx) => {
    const validator = schema._zod.bag.validator;
    if (validator !== void 0) {
      if (validator(value) !== COMPILE_INVALID)
        return true;
      if (validator.definite === true && _ctx === void 0)
        return false;
    }
    return validateFallback(schema, value, _ctx);
  });
  function validateFallback(schema, value, _ctx) {
    const ctx = _ctx ? { ..._ctx, async: false, abortEarly: true } : { async: false, abortEarly: true };
    const fallbackRun = schema._zod.bag.fallbackRun;
    let result;
    if (fallbackRun) {
      ctx[COMPILE_FALLBACK] = true;
      result = fallbackRun({ value, issues: [] }, ctx);
    } else {
      result = schema._zod.run({ value, issues: [] }, ctx);
    }
    if (result instanceof Promise) {
      throw new $ZodAsyncError();
    }
    return result.issues.length === 0;
  }
  const validateAsync$1 = async (schema, value, _ctx) => {
    const ctx = _ctx ? { ..._ctx, async: true, abortEarly: true } : { async: true, abortEarly: true };
    let result = schema._zod.run({ value, issues: [] }, ctx);
    if (result instanceof Promise)
      result = await result;
    return result.issues.length === 0;
  };
  const _encode = (_Err) => {
    const parse2 = _parse(_Err);
    const fn = (schema, value, _ctx, _params) => {
      const ctx = _ctx ? { ..._ctx, direction: "backward" } : { direction: "backward" };
      return parse2(schema, value, ctx, finalizeParams(fn, _params));
    };
    return fn;
  };
  const _decode = (_Err) => {
    const parse2 = _parse(_Err);
    const fn = (schema, value, _ctx, _params) => {
      return parse2(schema, value, _ctx, finalizeParams(fn, _params));
    };
    return fn;
  };
  const _encodeAsync = (_Err) => {
    const parseAsync2 = _parseAsync(_Err);
    const fn = async (schema, value, _ctx, _params) => {
      const ctx = _ctx ? { ..._ctx, direction: "backward" } : { direction: "backward" };
      return await parseAsync2(schema, value, ctx, finalizeParams(fn, _params));
    };
    return fn;
  };
  const _decodeAsync = (_Err) => {
    const parseAsync2 = _parseAsync(_Err);
    const fn = async (schema, value, _ctx, _params) => {
      return await parseAsync2(schema, value, _ctx, finalizeParams(fn, _params));
    };
    return fn;
  };
  const _safeEncode = (_Err) => (schema, value, _ctx) => {
    const ctx = _ctx ? { ..._ctx, direction: "backward" } : { direction: "backward" };
    return _safeParse(_Err)(schema, value, ctx);
  };
  const _safeDecode = (_Err) => (schema, value, _ctx) => {
    return _safeParse(_Err)(schema, value, _ctx);
  };
  const _safeEncodeAsync = (_Err) => async (schema, value, _ctx) => {
    const ctx = _ctx ? { ..._ctx, direction: "backward" } : { direction: "backward" };
    return _safeParseAsync(_Err)(schema, value, ctx);
  };
  const _safeDecodeAsync = (_Err) => async (schema, value, _ctx) => {
    return _safeParseAsync(_Err)(schema, value, _ctx);
  };
  const number$1 = /^-?\d+(?:\.\d+)?$/;
  const boolean$1 = /^(?:true|false)$/i;
  const $ZodCheck = /* @__PURE__ */ $constructor("$ZodCheck", (inst, def) => {
    var _a2;
    inst._zod ?? (inst._zod = {});
    inst._zod.def = def;
    (_a2 = inst._zod).onattach ?? (_a2.onattach = []);
  });
  const _whenHasLength = (payload) => {
    const val = payload.value;
    return !nullish(val) && val.length !== void 0;
  };
  const numericOriginMap = {
    number: "number",
    bigint: "bigint",
    object: "date"
  };
  const $ZodCheckLessThan = /* @__PURE__ */ $constructor("$ZodCheckLessThan", (inst, def) => {
    $ZodCheck.init(inst, def);
    const origin = numericOriginMap[typeof def.value];
    inst._zod.check = (payload) => {
      if (def.inclusive ? payload.value <= def.value : payload.value < def.value) {
        return;
      }
      payload.issues.push({
        origin: numericOriginMap[typeof payload.value] ?? origin,
        code: "too_big",
        maximum: typeof def.value === "object" ? def.value.getTime() : def.value,
        input: payload.value,
        inclusive: def.inclusive,
        inst,
        continue: !def.abort
      });
    };
  });
  const $ZodCheckGreaterThan = /* @__PURE__ */ $constructor("$ZodCheckGreaterThan", (inst, def) => {
    $ZodCheck.init(inst, def);
    const origin = numericOriginMap[typeof def.value];
    inst._zod.check = (payload) => {
      if (def.inclusive ? payload.value >= def.value : payload.value > def.value) {
        return;
      }
      payload.issues.push({
        origin: numericOriginMap[typeof payload.value] ?? origin,
        code: "too_small",
        minimum: typeof def.value === "object" ? def.value.getTime() : def.value,
        input: payload.value,
        inclusive: def.inclusive,
        inst,
        continue: !def.abort
      });
    };
  });
  const $ZodCheckMultipleOf = /* @__PURE__ */ $constructor("$ZodCheckMultipleOf", (inst, def) => {
    $ZodCheck.init(inst, def);
    inst._zod.check = (payload) => {
      if (typeof payload.value !== typeof def.value)
        throw new Error("Cannot mix number and bigint in multiple_of check.");
      const isMultiple = typeof payload.value === "bigint" ? (
        // `value % 0n` throws, and nothing is a multiple of zero — the number branch already fails this way via NaN
        def.value !== BigInt(0) && payload.value % def.value === BigInt(0)
      ) : floatSafeRemainder(payload.value, def.value) === 0;
      if (isMultiple)
        return;
      payload.issues.push({
        origin: typeof payload.value,
        code: "not_multiple_of",
        divisor: def.value,
        input: payload.value,
        inst,
        continue: !def.abort
      });
    };
  });
  const $ZodCheckNumberFormat = /* @__PURE__ */ $constructor("$ZodCheckNumberFormat", (inst, def) => {
    $ZodCheck.init(inst, def);
    def.format = def.format || "float64";
    const isInt = def.format?.includes("int");
    const origin = isInt ? "int" : "number";
    const [minimum, maximum] = NUMBER_FORMAT_RANGES[def.format];
    inst._zod.check = (payload) => {
      const input = payload.value;
      if (isInt) {
        if (!Number.isInteger(input)) {
          payload.issues.push({
            expected: origin,
            format: def.format,
            code: "invalid_type",
            continue: false,
            input,
            inst
          });
          return;
        }
        if (!Number.isSafeInteger(input)) {
          if (input > 0) {
            payload.issues.push({
              input,
              code: "too_big",
              maximum: Number.MAX_SAFE_INTEGER,
              note: "Integers must be within the safe integer range.",
              inst,
              origin,
              inclusive: true,
              continue: !def.abort
            });
          } else {
            payload.issues.push({
              input,
              code: "too_small",
              minimum: Number.MIN_SAFE_INTEGER,
              note: "Integers must be within the safe integer range.",
              inst,
              origin,
              inclusive: true,
              continue: !def.abort
            });
          }
          return;
        }
      }
      if (input < minimum) {
        payload.issues.push({
          origin: "number",
          input,
          code: "too_small",
          minimum,
          inclusive: true,
          inst,
          continue: !def.abort
        });
      }
      if (input > maximum) {
        payload.issues.push({
          origin: "number",
          input,
          code: "too_big",
          maximum,
          inclusive: true,
          inst,
          continue: !def.abort
        });
      }
    };
  });
  const $ZodCheckMaxLength = /* @__PURE__ */ $constructor("$ZodCheckMaxLength", (inst, def) => {
    var _a2;
    $ZodCheck.init(inst, def);
    (_a2 = inst._zod.def).when ?? (_a2.when = _whenHasLength);
    inst._zod.check = (payload) => {
      const input = payload.value;
      const units = input.length;
      const length = typeof input === "string" && units > def.maximum ? codePointLength(input) : units;
      if (length <= def.maximum)
        return;
      const origin = getLengthableOrigin(input);
      payload.issues.push({
        origin,
        code: "too_big",
        maximum: def.maximum,
        inclusive: true,
        input,
        inst,
        continue: !def.abort
      });
    };
  });
  const $ZodCheckMinLength = /* @__PURE__ */ $constructor("$ZodCheckMinLength", (inst, def) => {
    var _a2;
    $ZodCheck.init(inst, def);
    (_a2 = inst._zod.def).when ?? (_a2.when = _whenHasLength);
    inst._zod.check = (payload) => {
      const input = payload.value;
      const units = input.length;
      const length = typeof input === "string" && units >= def.minimum && units < def.minimum * 2 ? codePointLength(input) : units;
      if (length >= def.minimum)
        return;
      const origin = getLengthableOrigin(input);
      payload.issues.push({
        origin,
        code: "too_small",
        minimum: def.minimum,
        inclusive: true,
        input,
        inst,
        continue: !def.abort
      });
    };
  });
  const $ZodCheckLengthEquals = /* @__PURE__ */ $constructor("$ZodCheckLengthEquals", (inst, def) => {
    var _a2;
    $ZodCheck.init(inst, def);
    (_a2 = inst._zod.def).when ?? (_a2.when = _whenHasLength);
    inst._zod.check = (payload) => {
      const input = payload.value;
      const units = input.length;
      const length = typeof input === "string" && units >= def.length && units <= def.length * 2 ? codePointLength(input) : units;
      if (length === def.length)
        return;
      const origin = getLengthableOrigin(input);
      const tooBig = length > def.length;
      payload.issues.push({
        origin,
        ...tooBig ? { code: "too_big", maximum: def.length } : { code: "too_small", minimum: def.length },
        inclusive: true,
        exact: true,
        input: payload.value,
        inst,
        continue: !def.abort
      });
    };
  });
  const $ZodCheckOverwrite = /* @__PURE__ */ $constructor("$ZodCheckOverwrite", (inst, def) => {
    $ZodCheck.init(inst, def);
    inst._zod.check = (payload) => {
      payload.value = def.tx(payload.value);
    };
  });
  class Doc {
    constructor(args = [], closed = {}) {
      this.content = [];
      this.indent = 0;
      this.args = args;
      this.closed = closed;
    }
    // the compiler catches a child's throw and keeps writing into this doc, so the indent has to unwind with it
    indented(fn) {
      this.indent += 1;
      try {
        fn(this);
      } finally {
        this.indent -= 1;
      }
    }
    write(arg) {
      if (typeof arg === "function") {
        arg(this, { execution: "sync" });
        arg(this, { execution: "async" });
        return;
      }
      const content = arg;
      const lines = content.split("\n").filter((x2) => x2);
      const minIndent = Math.min(...lines.map((x2) => x2.length - x2.trimStart().length));
      const dedented = lines.map((x2) => x2.slice(minIndent)).map((x2) => " ".repeat(this.indent * 2) + x2);
      for (const line of dedented) {
        this.content.push(line);
      }
    }
    compile() {
      const F = Function;
      const content = this?.content ?? [``];
      const factory = new F(...Object.keys(this.closed), `return function (${this.args.join(", ")}) {
${content.join("\n")}
};`);
      return factory(...Object.values(this.closed));
    }
  }
  const version = {
    major: 4,
    minor: 6,
    patch: 6
  };
  const $ZodType = /* @__PURE__ */ $constructor("$ZodType", (inst, def) => {
    var _a2;
    inst ?? (inst = {});
    inst._zod.def = def;
    inst._zod.bag = inst._zod.bag || {};
    inst._zod.version = version;
    const defChecks = inst._zod.def.checks;
    const checks = inst._zod.traits.has("$ZodCheck") ? [inst, ...defChecks ?? []] : defChecks?.length ? [...defChecks] : [];
    for (const ch of checks) {
      for (const fn of ch._zod.onattach) {
        fn(inst);
      }
    }
    if (checks.length === 0) {
      (_a2 = inst._zod).deferred ?? (_a2.deferred = []);
      inst._zod.deferred?.push(() => {
        inst._zod.run = inst._zod.parse;
      });
    } else {
      const runChecks = (payload, checks2, ctx) => {
        if (payload.memo)
          return payload;
        let isAborted = aborted(payload);
        let asyncResult;
        for (const ch of checks2) {
          if (ch._zod.def.when) {
            if (explicitlyAborted(payload))
              continue;
            const shouldRun = ch._zod.def.when(payload);
            if (!shouldRun)
              continue;
          } else if (isAborted) {
            continue;
          }
          const currLen = payload.issues.length;
          const _2 = ch._zod.check(payload);
          if (_2 instanceof Promise && ctx?.async === false) {
            throw new $ZodAsyncError();
          }
          if (asyncResult || _2 instanceof Promise) {
            asyncResult = (asyncResult ?? Promise.resolve()).then(async () => {
              await _2;
              const nextLen = payload.issues.length;
              if (nextLen === currLen)
                return;
              attachSchema(payload.issues, currLen, inst);
              if (!isAborted)
                isAborted = aborted(payload, currLen);
            });
          } else {
            const nextLen = payload.issues.length;
            if (nextLen === currLen)
              continue;
            attachSchema(payload.issues, currLen, inst);
            if (!isAborted)
              isAborted = aborted(payload, currLen);
          }
        }
        if (asyncResult) {
          return asyncResult.then(() => {
            return payload;
          });
        }
        return payload;
      };
      const handleCanaryResult = (canary, payload, ctx) => {
        if (aborted(canary)) {
          canary.aborted = true;
          return canary;
        }
        const checkResult = runChecks(payload, checks, ctx);
        if (checkResult instanceof Promise) {
          if (ctx.async === false)
            throw new $ZodAsyncError();
          return checkResult.then((checkResult2) => inst._zod.parse(checkResult2, ctx));
        }
        return inst._zod.parse(checkResult, ctx);
      };
      inst._zod.run = (payload, ctx) => {
        if (ctx.skipChecks) {
          return inst._zod.parse(payload, ctx);
        }
        if (ctx.direction === "backward") {
          const canary = inst._zod.parse({ value: payload.value, issues: [] }, { ...ctx, skipChecks: true });
          if (canary instanceof Promise) {
            return canary.then((canary2) => {
              return handleCanaryResult(canary2, payload, ctx);
            });
          }
          return handleCanaryResult(canary, payload, ctx);
        }
        const result = inst._zod.parse(payload, ctx);
        if (result instanceof Promise) {
          if (ctx.async === false)
            throw new $ZodAsyncError();
          return result.then((result2) => runChecks(result2, checks, ctx));
        }
        return runChecks(result, checks, ctx);
      };
    }
  }, {
    // Wrappers extend this by installing a richer factory over it; reading it eagerly would defeat the laziness.
    get "~standard"() {
      return hide(this, "~standard", standardProps(this));
    },
    set "~standard"(value) {
      own(this, "~standard", value);
    }
  });
  const toStandardResult = (r2, ctx) => r2.issues.length ? { issues: r2.issues.map((iss) => finalizeIssue(iss, ctx, config())) } : { value: r2.value };
  async function validateAsync(inst, value) {
    const ctx = { async: true };
    return toStandardResult(await inst._zod.run({ value, issues: [] }, ctx), ctx);
  }
  function standardProps(inst) {
    return {
      validate: (value) => {
        const ctx = { async: false };
        try {
          const r2 = inst._zod.run({ value, issues: [] }, ctx);
          if (!(r2 instanceof Promise))
            return toStandardResult(r2, ctx);
        } catch (_2) {
        }
        return validateAsync(inst, value);
      },
      vendor: "zod",
      version: 1
    };
  }
  const $ZodNumber = /* @__PURE__ */ $constructor("$ZodNumber", (inst, def) => {
    $ZodType.init(inst, def);
    inst._zod.pattern = number$1;
    inst._zod.parse = (payload, _ctx) => {
      if (def.coerce)
        try {
          payload.value = Number(payload.value);
        } catch (_2) {
        }
      const input = payload.value;
      if (typeof input === "number" && !Number.isNaN(input) && Number.isFinite(input)) {
        return payload;
      }
      const received = typeof input === "number" ? Number.isNaN(input) ? "NaN" : !Number.isFinite(input) ? String(input) : void 0 : void 0;
      payload.issues.push({
        expected: "number",
        code: "invalid_type",
        input,
        inst,
        ...received ? { received } : {}
      });
      return payload;
    };
  });
  const $ZodNumberFormat = /* @__PURE__ */ $constructor("$ZodNumberFormat", (inst, def) => {
    $ZodCheckNumberFormat.init(inst, def);
    $ZodNumber.init(inst, def);
  });
  const $ZodBoolean = /* @__PURE__ */ $constructor("$ZodBoolean", (inst, def) => {
    $ZodType.init(inst, def);
    inst._zod.pattern = boolean$1;
    inst._zod.parse = (payload, _ctx) => {
      if (def.coerce)
        try {
          payload.value = Boolean(payload.value);
        } catch (_2) {
        }
      const input = payload.value;
      if (typeof input === "boolean")
        return payload;
      payload.issues.push({
        expected: "boolean",
        code: "invalid_type",
        input,
        inst
      });
      return payload;
    };
  });
  const $ZodUnknown = /* @__PURE__ */ $constructor("$ZodUnknown", (inst, def) => {
    $ZodType.init(inst, def);
    inst._zod.parse = (payload) => payload;
  });
  const $ZodNever = /* @__PURE__ */ $constructor("$ZodNever", (inst, def) => {
    $ZodType.init(inst, def);
    inst._zod.parse = (payload, _ctx) => {
      payload.issues.push({
        expected: "never",
        code: "invalid_type",
        input: payload.value,
        inst
      });
      return payload;
    };
  });
  function capSize(inst, size) {
    const caps = sizeCaps(inst._zod.def.checks);
    if (!caps.length)
      return;
    const cap = Math.min(...caps.map((c2) => c2[0]));
    const parse2 = inst._zod.parse;
    inst._zod.parse = (payload, ctx) => {
      const n2 = size(payload.value);
      if (n2 > cap && !ctx?.skipChecks && ctx?.direction !== "backward") {
        for (const [max, ch] of sizeCaps(inst._zod.def.checks)) {
          if (n2 > max && ch._zod.def.when(payload)) {
            const start = payload.issues.length;
            ch._zod.check(payload);
            payload.issues[start].continue = false;
            attachSchema(payload.issues, start, inst);
            return payload;
          }
        }
      }
      return parse2(payload, ctx);
    };
  }
  const arraySize = (input) => Array.isArray(input) ? input.length : -1;
  function handleArrayResult(result, final, index) {
    if (result.issues.length) {
      final.issues.push(...prefixIssues(index, result.issues));
    }
    final.value[index] = result.value;
  }
  const $ZodArray = /* @__PURE__ */ $constructor("$ZodArray", (inst, def) => {
    $ZodType.init(inst, def);
    const memo2 = globalConfig.memoizer;
    memo2?.attach(inst);
    inst._zod.parse = (payload, ctx) => {
      const input = payload.value;
      if (!Array.isArray(input)) {
        payload.issues.push({
          expected: "array",
          code: "invalid_type",
          input,
          inst
        });
        return payload;
      }
      payload.value = memo2 ? memo2.alloc(inst, payload, Array(input.length), ctx) : Array(input.length);
      const proms = [];
      const abortEarly = ctx?.abortEarly;
      for (let i2 = 0; i2 < input.length; i2++) {
        const item = input[i2];
        const result = def.element._zod.run({
          value: item,
          issues: []
        }, ctx);
        if (result instanceof Promise) {
          proms.push(result.then((result2) => handleArrayResult(result2, payload, i2)));
        } else {
          handleArrayResult(result, payload, i2);
          if (abortEarly && result.issues.length !== 0 && aborted(result))
            break;
        }
      }
      if (proms.length) {
        return Promise.all(proms).then(() => payload);
      }
      return payload;
    };
    capSize(inst, arraySize);
  });
  function handlePropertyResult(result, final, key, input, optin, optout) {
    const isPresent = key in input;
    const isOptionalOut = optout === "optional";
    if (!isPresent && isOptionalOut && optin === "optional") {
      return;
    }
    if (result.issues.length) {
      if (optin !== void 0 && isOptionalOut && !isPresent) {
        return;
      }
      final.issues.push(...prefixIssues(key, result.issues));
    }
    if (!isPresent && optin === void 0) {
      if (!result.issues.length) {
        final.issues.push({
          code: "invalid_type",
          expected: "nonoptional",
          input: void 0,
          path: [key]
        });
      }
      return;
    }
    if (result.value === void 0) {
      if (isPresent || optin === "defaulted" && !isOptionalOut) {
        final.value[key] = void 0;
      }
    } else {
      final.value[key] = result.value;
    }
  }
  const NO_SYMBOL_KEYS = [];
  function normalizeDef(def) {
    const keys2 = Object.keys(def.shape);
    const ownSymbols = Object.getOwnPropertySymbols(def.shape);
    const symbolKeys = ownSymbols.length ? ownSymbols : NO_SYMBOL_KEYS;
    const allKeys = symbolKeys.length ? [...keys2, ...symbolKeys] : keys2;
    for (const k of allKeys) {
      if (!def.shape?.[k]?._zod?.traits?.has("$ZodType")) {
        throw new Error(`Invalid element at key "${String(k)}": expected a Zod schema`);
      }
    }
    const okeys = optionalKeys(def.shape);
    return {
      ...def,
      allKeys,
      symbolKeys,
      // string-only: handleCatchall matches it against `for...in`, which never yields a symbol
      keySet: new Set(keys2),
      numKeys: keys2.length,
      optionalKeys: new Set(okeys)
    };
  }
  function handleCatchall(proms, input, payload, ctx, def, inst, abortEarly) {
    const unrecognized = [];
    const keySet = def.keySet;
    const _catchall = def.catchall._zod;
    const t2 = _catchall.def.type;
    const optin = _catchall.optin;
    const optout = _catchall.optout;
    let seen = 0;
    for (const key in input) {
      if (abortEarly && payload.issues.length !== seen) {
        if (aborted(payload, seen))
          break;
        seen = payload.issues.length;
      }
      if (keySet.has(key))
        continue;
      if (key === "__proto__") {
        if (t2 === "never")
          unrecognized.push(key);
        continue;
      }
      if (t2 === "never") {
        unrecognized.push(key);
        continue;
      }
      const r2 = _catchall.run({ value: input[key], issues: [] }, ctx);
      if (r2 instanceof Promise) {
        proms.push(r2.then((r3) => handlePropertyResult(r3, payload, key, input, optin, optout)));
      } else {
        handlePropertyResult(r2, payload, key, input, optin, optout);
      }
    }
    if (unrecognized.length) {
      payload.issues.push({
        code: "unrecognized_keys",
        keys: unrecognized,
        input,
        inst,
        // Describes the shape of the input, not the validity of the parsed value, so it never aborts. The parse still fails; the schema's own checks just get to run first, and an enclosing intersection can reconcile the key against a sibling operand.
        continue: true
      });
    }
    if (!proms.length)
      return payload;
    return Promise.all(proms).then(() => {
      return payload;
    });
  }
  const $ZodObject = /* @__PURE__ */ $constructor("$ZodObject", (inst, def) => {
    $ZodType.init(inst, def);
    const desc = Object.getOwnPropertyDescriptor(def, "shape");
    const sh = desc?.get ? desc.get.raw : def.shape ?? {};
    if (sh) {
      const get2 = () => {
        const newSh = { ...sh };
        Object.defineProperty(def, "shape", { value: newSh });
        get2.raw = newSh;
        return newSh;
      };
      get2.raw = sh;
      Object.defineProperty(def, "shape", { get: get2 });
    }
    const _normalized = cached(() => normalizeDef(def));
    defineLazyInternal(inst, "propValues", (zod) => {
      const shape = zod.def.shape;
      const propValues = {};
      for (const key in shape) {
        const field = shape[key]._zod;
        if (field.values) {
          if (!Object.prototype.hasOwnProperty.call(propValues, key)) {
            assignProp(propValues, key, /* @__PURE__ */ new Set());
          }
          for (const v2 of field.values)
            propValues[key].add(v2);
          if (field.optin !== void 0)
            propValues[key].add(void 0);
        }
      }
      return propValues;
    });
    const isObject2 = isObject$1;
    const catchall = def.catchall;
    let value;
    const memo2 = globalConfig.memoizer;
    memo2?.attach(inst);
    inst._zod.parse = (payload, ctx) => {
      value ?? (value = _normalized.value);
      const input = payload.value;
      if (!isObject2(input)) {
        payload.issues.push({
          expected: "object",
          code: "invalid_type",
          input,
          inst
        });
        return payload;
      }
      payload.value = memo2 ? memo2.alloc(inst, payload, {}, ctx) : {};
      const proms = [];
      const shape = value.shape;
      const abortEarly = ctx?.abortEarly;
      let seen = payload.issues.length;
      for (const key of value.allKeys) {
        if (abortEarly && payload.issues.length !== seen) {
          if (aborted(payload, seen))
            break;
          seen = payload.issues.length;
        }
        if (key === "__proto__")
          continue;
        const el = shape[key];
        const optin = el._zod.optin;
        const optout = el._zod.optout;
        const r2 = el._zod.run({ value: input[key], issues: [] }, ctx);
        if (r2 instanceof Promise) {
          proms.push(r2.then((r3) => handlePropertyResult(r3, payload, key, input, optin, optout)));
        } else {
          handlePropertyResult(r2, payload, key, input, optin, optout);
        }
      }
      if (!catchall) {
        return proms.length ? Promise.all(proms).then(() => payload) : payload;
      }
      return handleCatchall(proms, input, payload, ctx, _normalized.value, inst, abortEarly === true);
    };
  });
  const $ZodObjectJIT = /* @__PURE__ */ $constructor("$ZodObjectJIT", (inst, def) => {
    $ZodObject.init(inst, def);
    const superParse = inst._zod.parse;
    const _normalized = cached(() => normalizeDef(def));
    const memo2 = globalConfig.memoizer;
    const generateFastpass = (shape) => {
      const normalized = _normalized.value;
      const syms = normalized.symbolKeys;
      const doc = new Doc(["payload", "ctx"], { shape, inst, memo: memo2, syms });
      const parseStr = (k) => `shape[${k}]._zod.run({ value: input[${k}], issues: [] }, ctx)`;
      const prefixStr = (id, k) => `
          let ${id}_ab = false;
          for (let i = 0; i < ${id}.issues.length; i++) {
            const iss = ${id}.issues[i];
            iss.path = iss.path ? [${k}, ...iss.path] : [${k}];
            payload.issues.push(iss);
            if (iss.continue !== true) ${id}_ab = true;
          }
          if (${id}_ab && ctx && ctx.abortEarly) {
            payload.value = newResult;
            return payload;
          }`;
      doc.write(`const input = payload.value;`);
      const ids = /* @__PURE__ */ Object.create(null);
      let counter = 0;
      for (const key of normalized.allKeys) {
        ids[key] = `key_${counter++}`;
      }
      doc.write(memo2 ? `const newResult = memo.alloc(inst, payload, {}, ctx);` : `const newResult = {};`);
      for (const key of normalized.allKeys) {
        if (key === "__proto__")
          continue;
        const id = ids[key];
        const k = typeof key === "symbol" ? `syms[${syms.indexOf(key)}]` : esc(key);
        const isPresent = `${k} in input`;
        const schema = shape[key];
        const optin = schema?._zod?.optin;
        const isOptionalIn = optin !== void 0;
        const isOptionalOut = schema?._zod?.optout === "optional";
        doc.write(`const ${id} = ${parseStr(k)};`);
        if (isOptionalIn && isOptionalOut) {
          const assign = optin === "optional" ? `${id}_present` : `${id}.value !== undefined || ${id}_present`;
          doc.write(`
        const ${id}_present = ${isPresent};
        if (!${id}.issues.length || ${id}_present) {
          if (${id}.issues.length) {${prefixStr(id, k)}
          }

          if (${assign}) {
            newResult[${k}] = ${id}.value;
          }
        }

      `);
        } else if (!isOptionalIn) {
          doc.write(`
        const ${id}_present = ${isPresent};
        if (${id}.issues.length) {${prefixStr(id, k)}
        }
        if (!${id}_present && !${id}.issues.length) {
          payload.issues.push({
            code: "invalid_type",
            expected: "nonoptional",
            input: undefined,
            path: [${k}]
          });
          if (ctx && ctx.abortEarly) {
            payload.value = newResult;
            return payload;
          }
        }

        if (${id}_present) {
          newResult[${k}] = ${id}.value;
        }

      `);
        } else {
          doc.write(`
        if (${id}.issues.length) {${prefixStr(id, k)}
        }
      `);
          if (optin === "defaulted") {
            doc.write(`newResult[${k}] = ${id}.value;`);
          } else {
            doc.write(`
        if (${id}.value !== undefined || ${isPresent}) {
          newResult[${k}] = ${id}.value;
        }
      `);
          }
        }
      }
      doc.write(`payload.value = newResult;`);
      doc.write(`return payload;`);
      return doc.compile();
    };
    let fastpass;
    const isObject2 = isObject$1;
    const jit = !globalConfig.jitless;
    const allowsEval$1 = allowsEval;
    const fastEnabled = jit && allowsEval$1.value;
    const catchall = def.catchall;
    let value;
    inst._zod.parse = (payload, ctx) => {
      value ?? (value = _normalized.value);
      const input = payload.value;
      if (!isObject2(input)) {
        payload.issues.push({
          expected: "object",
          code: "invalid_type",
          input,
          inst
        });
        return payload;
      }
      if (jit && fastEnabled && ctx?.async === false && ctx.jitless !== true) {
        if (!fastpass)
          fastpass = generateFastpass(def.shape);
        payload = fastpass(payload, ctx);
        if (!catchall)
          return payload;
        return handleCatchall([], input, payload, ctx, value, inst, ctx?.abortEarly === true);
      }
      return superParse(payload, ctx);
    };
  });
  function handleUnionResults(results, final, inst, ctx) {
    for (const result of results) {
      if (result.issues.length === 0) {
        final.value = result.value;
        return final;
      }
    }
    const nonaborted = results.filter((r2) => !aborted(r2));
    if (nonaborted.length === 1) {
      final.value = nonaborted[0].value;
      return nonaborted[0];
    }
    final.issues.push({
      code: "invalid_union",
      input: final.value,
      inst,
      errors: results.map((result) => result.issues.map((iss) => finalizeIssue(iss, ctx, config())))
    });
    return final;
  }
  const $ZodUnion = /* @__PURE__ */ $constructor("$ZodUnion", (inst, def) => {
    $ZodType.init(inst, def);
    defineLazyInternal(inst, "optin", (zod) => zod.def.options.some((o2) => o2._zod.optin === "defaulted") ? "defaulted" : zod.def.options.some((o2) => o2._zod.optin !== void 0) ? "optional" : void 0);
    defineLazyInternal(inst, "optout", (zod) => zod.def.options.some((o2) => o2._zod.optout === "optional") ? "optional" : void 0);
    defineLazyInternal(inst, "values", (zod) => {
      if (zod.def.options.every((o2) => o2._zod.values)) {
        return new Set(zod.def.options.flatMap((option) => Array.from(option._zod.values)));
      }
      return void 0;
    });
    defineLazyInternal(inst, "pattern", (zod) => {
      if (zod.def.options.every((o2) => o2._zod.pattern)) {
        const patterns = zod.def.options.map((o2) => o2._zod.pattern);
        return new RegExp(`^(${patterns.map((p2) => cleanRegex(p2.source)).join("|")})$`);
      }
      return void 0;
    });
    const first = def.options.length === 1 ? def.options[0]._zod.run : null;
    inst._zod.parse = (payload, ctx) => {
      if (first) {
        return first(payload, ctx);
      }
      let async = false;
      const results = [];
      for (const option of def.options) {
        const result = option._zod.run({
          value: payload.value,
          issues: []
        }, ctx);
        if (result instanceof Promise) {
          results.push(result);
          async = true;
        } else {
          if (result.issues.length === 0)
            return result;
          results.push(result);
        }
      }
      if (!async)
        return handleUnionResults(results, payload, inst, ctx);
      return Promise.all(results).then((results2) => {
        return handleUnionResults(results2, payload, inst, ctx);
      });
    };
  });
  const $ZodIntersection = /* @__PURE__ */ $constructor("$ZodIntersection", (inst, def) => {
    $ZodType.init(inst, def);
    inst._zod.parse = (payload, ctx) => {
      const input = payload.value;
      const left = def.left._zod.run({ value: input, issues: [] }, ctx);
      const right = def.right._zod.run({ value: input, issues: [] }, ctx);
      const async = left instanceof Promise || right instanceof Promise;
      if (async) {
        return Promise.all([left, right]).then(([left2, right2]) => {
          return handleIntersectionResults(payload, left2, right2);
        });
      }
      return handleIntersectionResults(payload, left, right);
    };
  });
  function mergeValues(a2, b2) {
    if (a2 === b2) {
      return { valid: true, data: a2 };
    }
    if (a2 instanceof Date && b2 instanceof Date && +a2 === +b2) {
      return { valid: true, data: a2 };
    }
    if (isPlainObject(a2) && isPlainObject(b2)) {
      const bKeys = Object.keys(b2);
      const sharedKeys = Object.keys(a2).filter((key) => bKeys.indexOf(key) !== -1);
      const newObj = { ...a2, ...b2 };
      if (Object.prototype.hasOwnProperty.call(newObj, "__proto__"))
        delete newObj.__proto__;
      for (const key of sharedKeys) {
        if (key === "__proto__")
          continue;
        const sharedValue = mergeValues(a2[key], b2[key]);
        if (!sharedValue.valid) {
          return {
            valid: false,
            mergeErrorPath: [key, ...sharedValue.mergeErrorPath]
          };
        }
        newObj[key] = sharedValue.data;
      }
      return { valid: true, data: newObj };
    }
    if (Array.isArray(a2) && Array.isArray(b2)) {
      if (a2.length !== b2.length) {
        return { valid: false, mergeErrorPath: [] };
      }
      const newArray = [];
      for (let index = 0; index < a2.length; index++) {
        const itemA = a2[index];
        const itemB = b2[index];
        const sharedValue = mergeValues(itemA, itemB);
        if (!sharedValue.valid) {
          return {
            valid: false,
            mergeErrorPath: [index, ...sharedValue.mergeErrorPath]
          };
        }
        newArray.push(sharedValue.data);
      }
      return { valid: true, data: newArray };
    }
    return { valid: false, mergeErrorPath: [] };
  }
  function handleIntersectionResults(result, left, right) {
    const unrecKeys = /* @__PURE__ */ new Map();
    let unrecIssue;
    const keyIssues = /* @__PURE__ */ new Map();
    const collect = (iss, side) => {
      let keys2;
      if (iss.code === "unrecognized_keys" && !iss.path?.length) {
        unrecIssue ?? (unrecIssue = iss);
        keys2 = iss.keys;
      } else if (iss.code === "invalid_key" && iss.origin === "record" && iss.path?.length === 1) {
        const k = String(iss.path[0]);
        if (!keyIssues.has(k))
          keyIssues.set(k, iss);
        keys2 = [k];
      } else {
        return false;
      }
      for (const k of keys2) {
        if (!unrecKeys.has(k))
          unrecKeys.set(k, {});
        unrecKeys.get(k)[side] = true;
      }
      return true;
    };
    for (const iss of left.issues) {
      if (!collect(iss, "l"))
        result.issues.push(iss);
    }
    for (const iss of right.issues) {
      if (!collect(iss, "r"))
        result.issues.push(iss);
    }
    const bothKeys = [...unrecKeys].filter(([, f2]) => f2.l && f2.r).map(([k]) => k);
    if (bothKeys.length) {
      const aggregated = unrecIssue ? bothKeys.filter((k) => unrecIssue.keys.includes(k)) : [];
      if (aggregated.length)
        result.issues.push({ ...unrecIssue, keys: aggregated });
      for (const k of bothKeys) {
        if (!aggregated.includes(k) && keyIssues.has(k))
          result.issues.push(keyIssues.get(k));
      }
    }
    const merged = mergeValues(left.value, right.value);
    if (!merged.valid) {
      if (aborted(result))
        return result;
      throw new Error(`Unmergable intersection. Error path: ${JSON.stringify(merged.mergeErrorPath)}`);
    }
    result.value = merged.data;
    return result;
  }
  const $ZodEnum = /* @__PURE__ */ $constructor("$ZodEnum", (inst, def) => {
    $ZodType.init(inst, def);
    const values = getEnumValues(def.entries);
    const valuesSet = new Set(values);
    inst._zod.values = valuesSet;
    defineLazyInternal(inst, "pattern", (zod) => {
      const patternValues = getEnumValues(zod.def.entries).filter((k) => propertyKeyTypes.has(typeof k));
      return new RegExp(patternValues.length ? `^(${patternValues.map((o2) => escapeRegex(o2.toString())).join("|")})$` : "^[^\\s\\S]$");
    });
    inst._zod.parse = (payload, _ctx) => {
      const input = payload.value;
      if (valuesSet.has(input)) {
        return payload;
      }
      payload.issues.push({
        code: "invalid_value",
        values,
        input,
        inst
      });
      return payload;
    };
  });
  const $ZodTransform = /* @__PURE__ */ $constructor("$ZodTransform", (inst, def) => {
    $ZodType.init(inst, def);
    inst._zod.optin = "optional";
    globalConfig.memoizer?.guard(inst);
    inst._zod.parse = (payload, ctx) => {
      if (ctx.direction === "backward") {
        throw new $ZodEncodeError(inst.constructor.name);
      }
      const _out = def.transform(payload.value, payload);
      if (ctx.async) {
        const output = _out instanceof Promise ? _out : Promise.resolve(_out);
        return output.then((output2) => {
          payload.value = output2;
          return payload;
        });
      }
      if (_out instanceof Promise) {
        throw new $ZodAsyncError();
      }
      payload.value = _out;
      return payload;
    };
  });
  function handleOptionalResult(payload, result) {
    payload.value = result.issues.length ? void 0 : result.value;
    return payload;
  }
  const $ZodOptional = /* @__PURE__ */ $constructor("$ZodOptional", (inst, def) => {
    $ZodType.init(inst, def);
    defineLazyInternal(inst, "optin", (zod) => zod.def.innerType._zod.optin === "defaulted" ? "defaulted" : "optional");
    inst._zod.optout = "optional";
    defineLazyInternal(inst, "values", (zod) => {
      const values = zod.def.innerType._zod.values;
      return values ? /* @__PURE__ */ new Set([...values, void 0]) : void 0;
    });
    defineLazyInternal(inst, "pattern", (zod) => {
      const pattern = zod.def.innerType._zod.pattern;
      return pattern ? new RegExp(`^(${cleanRegex(pattern.source)})?$`) : void 0;
    });
    inst._zod.parse = (payload, ctx) => {
      if (payload.value === void 0) {
        if (def.innerType._zod.optin !== "defaulted")
          return payload;
        const result = def.innerType._zod.run({ value: payload.value, issues: [] }, ctx);
        if (result instanceof Promise)
          return result.then((result2) => handleOptionalResult(payload, result2));
        return handleOptionalResult(payload, result);
      }
      return def.innerType._zod.run(payload, ctx);
    };
  });
  const $ZodExactOptional = /* @__PURE__ */ $constructor("$ZodExactOptional", (inst, def) => {
    $ZodOptional.init(inst, def);
    defineLazyInternal(inst, "values", (zod) => zod.def.innerType._zod.values);
    defineLazyInternal(inst, "pattern", (zod) => zod.def.innerType._zod.pattern);
    inst._zod.parse = (payload, ctx) => {
      return def.innerType._zod.run(payload, ctx);
    };
  });
  const $ZodNullable = /* @__PURE__ */ $constructor("$ZodNullable", (inst, def) => {
    $ZodType.init(inst, def);
    defineLazyInternal(inst, "optin", (zod) => zod.def.innerType._zod.optin);
    defineLazyInternal(inst, "optout", (zod) => zod.def.innerType._zod.optout);
    defineLazyInternal(inst, "pattern", (zod) => {
      const pattern = zod.def.innerType._zod.pattern;
      return pattern ? new RegExp(`^(${cleanRegex(pattern.source)}|null)$`) : void 0;
    });
    defineLazyInternal(inst, "values", (zod) => {
      return zod.def.innerType._zod.values ? /* @__PURE__ */ new Set([...zod.def.innerType._zod.values, null]) : void 0;
    });
    inst._zod.parse = (payload, ctx) => {
      if (payload.value === null)
        return payload;
      return def.innerType._zod.run(payload, ctx);
    };
  });
  const $ZodDefault = /* @__PURE__ */ $constructor("$ZodDefault", (inst, def) => {
    $ZodType.init(inst, def);
    inst._zod.optin = "defaulted";
    defineLazyInternal(inst, "values", (zod) => zod.def.innerType._zod.values);
    inst._zod.parse = (payload, ctx) => {
      if (ctx.direction === "backward") {
        return def.innerType._zod.run(payload, ctx);
      }
      if (payload.value === void 0) {
        payload.value = def.defaultValue;
        return payload;
      }
      const result = def.innerType._zod.run(payload, ctx);
      if (result instanceof Promise) {
        return result.then((result2) => handleDefaultResult(result2, def));
      }
      return handleDefaultResult(result, def);
    };
  });
  function handleDefaultResult(payload, def) {
    if (payload.value === void 0) {
      payload.value = def.defaultValue;
    }
    return payload;
  }
  const $ZodPrefault = /* @__PURE__ */ $constructor("$ZodPrefault", (inst, def) => {
    $ZodType.init(inst, def);
    inst._zod.optin = "defaulted";
    defineLazyInternal(inst, "values", (zod) => zod.def.innerType._zod.values);
    inst._zod.parse = (payload, ctx) => {
      if (ctx.direction === "backward") {
        return def.innerType._zod.run(payload, ctx);
      }
      if (payload.value === void 0) {
        payload.value = def.defaultValue;
      }
      return def.innerType._zod.run(payload, ctx);
    };
  });
  const $ZodNonOptional = /* @__PURE__ */ $constructor("$ZodNonOptional", (inst, def) => {
    $ZodType.init(inst, def);
    defineLazyInternal(inst, "values", (zod) => {
      const v2 = zod.def.innerType._zod.values;
      return v2 ? new Set([...v2].filter((x2) => x2 !== void 0)) : void 0;
    });
    inst._zod.parse = (payload, ctx) => {
      const result = def.innerType._zod.run(payload, ctx);
      if (result instanceof Promise) {
        return result.then((result2) => handleNonOptionalResult(result2, inst));
      }
      return handleNonOptionalResult(result, inst);
    };
  });
  function handleNonOptionalResult(payload, inst) {
    if (!payload.issues.length && payload.value === void 0) {
      payload.issues.push({
        code: "invalid_type",
        expected: "nonoptional",
        input: payload.value,
        inst
      });
    }
    return payload;
  }
  function handleCatchResult(payload, result, def, ctx) {
    if (!result.issues.length) {
      payload.value = result.value;
      if (result.memo)
        payload.memo = true;
      return payload;
    }
    payload.value = def.catchValue({
      ...result,
      value: payload.value,
      error: {
        issues: result.issues.map((iss) => finalizeIssue(iss, ctx, config()))
      },
      input: payload.value
    });
    return payload;
  }
  const $ZodCatch = /* @__PURE__ */ $constructor("$ZodCatch", (inst, def) => {
    $ZodType.init(inst, def);
    defineLazyInternal(inst, "optin", (zod) => zod.def.innerType._zod.optin === "defaulted" ? "defaulted" : "optional");
    defineLazyInternal(inst, "optout", (zod) => zod.def.innerType._zod.optout);
    defineLazyInternal(inst, "values", (zod) => zod.def.innerType._zod.values);
    inst._zod.parse = (payload, ctx) => {
      if (ctx.direction === "backward") {
        return def.innerType._zod.run(payload, ctx);
      }
      const result = def.innerType._zod.run({ value: payload.value, issues: [] }, ctx);
      if (result instanceof Promise) {
        return result.then((result2) => handleCatchResult(payload, result2, def, ctx));
      }
      return handleCatchResult(payload, result, def, ctx);
    };
  });
  const $ZodPipe = /* @__PURE__ */ $constructor("$ZodPipe", (inst, def) => {
    $ZodType.init(inst, def);
    defineLazyInternal(inst, "values", (zod) => zod.def.in._zod.values);
    defineLazyInternal(inst, "optin", (zod) => zod.def.in._zod.optin);
    defineLazyInternal(inst, "optout", (zod) => zod.def.out._zod.optout);
    defineLazyInternal(inst, "propValues", (zod) => zod.def.in._zod.propValues);
    inst._zod.parse = (payload, ctx) => {
      if (ctx.direction === "backward") {
        const right = def.out._zod.run(payload, ctx);
        if (right instanceof Promise) {
          return right.then((right2) => handlePipeResult(right2, def.in, ctx));
        }
        return handlePipeResult(right, def.in, ctx);
      }
      const left = def.in._zod.run(payload, ctx);
      if (left instanceof Promise) {
        return left.then((left2) => handlePipeResult(left2, def.out, ctx));
      }
      return handlePipeResult(left, def.out, ctx);
    };
  });
  function handlePipeResult(left, next, ctx) {
    if (left.issues.some((iss) => iss.code !== "unrecognized_keys")) {
      left.aborted = true;
      return left;
    }
    return next._zod.run({ value: left.value, issues: left.issues }, ctx);
  }
  const $ZodReadonly = /* @__PURE__ */ $constructor("$ZodReadonly", (inst, def) => {
    $ZodType.init(inst, def);
    defineLazyInternal(inst, "propValues", (zod) => zod.def.innerType._zod.propValues);
    defineLazyInternal(inst, "values", (zod) => zod.def.innerType._zod.values);
    defineLazyInternal(inst, "optin", (zod) => zod.def.innerType?._zod?.optin);
    defineLazyInternal(inst, "optout", (zod) => zod.def.innerType?._zod?.optout);
    inst._zod.parse = (payload, ctx) => {
      if (ctx.direction === "backward") {
        return def.innerType._zod.run(payload, ctx);
      }
      const result = def.innerType._zod.run(payload, ctx);
      if (result instanceof Promise) {
        return result.then(handleReadonlyResult);
      }
      return handleReadonlyResult(result);
    };
  });
  function handleReadonlyResult(payload) {
    if (!payload.memo)
      payload.value = Object.freeze(payload.value);
    return payload;
  }
  const $ZodCustom = /* @__PURE__ */ $constructor("$ZodCustom", (inst, def) => {
    $ZodCheck.init(inst, def);
    $ZodType.init(inst, def);
    inst._zod.parse = (payload, _2) => {
      return payload;
    };
    inst._zod.check = (payload) => {
      const input = payload.value;
      const r2 = def.fn(input);
      if (r2 instanceof Promise) {
        return r2.then((r3) => handleRefineResult(r3, payload, input, inst));
      }
      handleRefineResult(r2, payload, input, inst);
      return;
    };
  });
  function handleRefineResult(result, payload, input, inst) {
    if (!result) {
      const _iss = {
        code: "custom",
        input,
        inst,
        // incorporates params.error into issue reporting
        path: [...inst._zod.def.path ?? []],
        // incorporates params.error into issue reporting
        continue: !inst._zod.def.abort
        // params: inst._zod.def.params,
      };
      if (inst._zod.def.params)
        _iss.params = inst._zod.def.params;
      payload.issues.push(issue(_iss));
    }
  }
  class $ZodCyclicError extends Error {
    constructor() {
      super(`Cannot parse a reference cycle that closes through a transform`);
      this.name = "ZodCyclicError";
    }
  }
  const STATE = "~memo";
  const NO_ISSUES = [];
  function isRef(value) {
    return value !== null && typeof value === "object";
  }
  function cloneIssues(issues) {
    return issues.map((iss) => iss.path ? { ...iss, path: iss.path.slice() } : { ...iss });
  }
  const recursive = /* @__PURE__ */ new WeakMap();
  const NONE = 0;
  const ASSUMED = 1;
  const PROVEN = 2;
  function isRecursive(inst, stack, resolve) {
    const cached2 = recursive.get(inst);
    if (cached2 !== void 0)
      return cached2 ? PROVEN : NONE;
    if (stack.has(inst))
      return PROVEN;
    stack.add(inst);
    let result = NONE;
    const check = (child) => {
      if (result !== PROVEN && child?._zod) {
        const answer = isRecursive(child, stack);
        if (answer > result)
          result = answer;
      }
    };
    const shape = (sh, spread) => {
      let answer = NONE;
      for (const key of Reflect.ownKeys(sh)) {
        const desc = Object.getOwnPropertyDescriptor(sh, key);
        if (!desc.enumerable)
          continue;
        const child = desc.get ? ASSUMED : desc.value?._zod ? isRecursive(desc.value, stack) : NONE;
        if (child > answer)
          answer = child;
      }
      return answer;
    };
    const merge2 = (answer) => {
      if (answer > result)
        result = answer;
    };
    const def = inst._zod.def;
    const kind = def.type;
    switch (kind) {
      case "object": {
        const raw = rawShape(def);
        merge2(raw ? shape(raw) : ASSUMED);
        check(def.catchall);
        break;
      }
      case "array":
        check(def.element);
        break;
      case "tuple":
        for (const el of def.items)
          check(el);
        check(def.rest);
        break;
      case "record":
      case "map":
        check(def.keyType);
        check(def.valueType);
        break;
      case "set":
        check(def.valueType);
        break;
      case "union":
        for (const el of def.options)
          check(el);
        break;
      case "intersection":
        check(def.left);
        check(def.right);
        break;
      case "optional":
      case "nullable":
      case "default":
      case "prefault":
      case "catch":
      case "readonly":
      case "nonoptional":
      case "promise":
      case "success":
        check(def.innerType);
        break;
      case "pipe":
        check(def.in);
        check(def.out);
        break;
      case "function":
        check(def.input);
        check(def.output);
        break;
      // `$ZodLazy` caches its inner on the def, so a resolved edge is followed exactly
      case "lazy": {
        const inner = def._cachedInner ?? void 0;
        merge2(inner ? isRecursive(inner, stack) : ASSUMED);
        break;
      }
      // a leaf by choice: `parts` are regex fragments, not data positions
      case "template_literal":
      // leaves
      case "string":
      case "number":
      case "int":
      case "boolean":
      case "bigint":
      case "symbol":
      case "undefined":
      case "null":
      case "void":
      case "never":
      case "any":
      case "unknown":
      case "date":
      case "nan":
      case "enum":
      case "literal":
      case "file":
      case "transform":
      case "custom":
        break;
      default: {
        for (const key in def) {
          const desc = Object.getOwnPropertyDescriptor(def, key);
          if (!desc || desc.get)
            continue;
          const value = desc.value;
          if (!value || typeof value !== "object")
            continue;
          if (value._zod)
            check(value);
          else if (Array.isArray(value))
            for (const el of value)
              check(el);
        }
      }
    }
    stack.delete(inst);
    return settle(inst, result);
  }
  function settle(inst, answer) {
    if (answer !== ASSUMED)
      recursive.set(inst, answer === PROVEN);
    return answer;
  }
  function bucketFor(state, inst) {
    let bucket = state.buckets.get(inst);
    if (!bucket) {
      bucket = /* @__PURE__ */ new WeakMap();
      state.buckets.set(inst, bucket);
    }
    return bucket;
  }
  let handoff;
  const open = [];
  const memo = {
    alloc(_inst, payload, empty) {
      const bucket = handoff;
      if (!bucket)
        return empty;
      handoff = void 0;
      const entry = { value: empty, issues: null };
      bucket.set(payload.value, entry);
      open.push(entry);
      return empty;
    },
    guard(inst) {
      var _a2;
      (_a2 = inst._zod).deferred ?? (_a2.deferred = []);
      inst._zod.deferred.push(() => {
        const base = inst._zod.parse;
        const wrapped = (payload, ctx) => {
          if (ctx.direction !== "backward" && isBackEdge(ctx, payload.value))
            throw new $ZodCyclicError();
          return base(payload, ctx);
        };
        inst._zod.parse = wrapped;
        if (inst._zod.run === base)
          inst._zod.run = wrapped;
      });
    },
    attach(inst) {
      var _a2;
      let isRecursiveInst;
      let rechecked = false;
      let lastCtx;
      let lastBucket;
      (_a2 = inst._zod).deferred ?? (_a2.deferred = []);
      inst._zod.deferred.push(() => {
        const base = inst._zod.parse;
        const wrapped = (payload, ctx) => {
          if (isRecursiveInst === void 0) {
            const walked = isRecursive(inst, /* @__PURE__ */ new Set());
            if (walked === NONE) {
              inst._zod.parse = base;
              if (inst._zod.run === wrapped)
                inst._zod.run = base;
              return base(payload, ctx);
            }
            if (walked === PROVEN || rechecked)
              isRecursiveInst = true;
            else
              rechecked = true;
          }
          const input = payload.value;
          if (!isRef(input))
            return base(payload, ctx);
          let state = ctx[STATE];
          if (!state) {
            state = { buckets: /* @__PURE__ */ new WeakMap(), backEdges: void 0 };
            ctx[STATE] = state;
          }
          let bucket;
          if (lastCtx === ctx) {
            bucket = lastBucket;
          } else {
            bucket = bucketFor(state, inst);
            lastCtx = ctx;
            lastBucket = bucket;
          }
          const hit = bucket.get(input);
          if (hit) {
            payload.value = hit.value;
            if (hit.issues) {
              if (hit.issues.length)
                payload.issues.push(...cloneIssues(hit.issues));
            } else {
              payload.memo = true;
              state.backEdges ?? (state.backEdges = /* @__PURE__ */ new WeakSet());
              state.backEdges.add(hit.value);
            }
            return payload;
          }
          handoff = bucket;
          const depth = open.length;
          const result = base(payload, ctx);
          handoff = void 0;
          const entry = open.length > depth ? open.pop() : void 0;
          if (result instanceof Promise) {
            return result.then((r2) => {
              if (entry)
                entry.issues = r2.issues.length ? cloneIssues(r2.issues) : NO_ISSUES;
              return r2;
            });
          }
          if (entry)
            entry.issues = result.issues.length ? cloneIssues(result.issues) : NO_ISSUES;
          return result;
        };
        inst._zod.parse = wrapped;
        if (inst._zod.run === base)
          inst._zod.run = wrapped;
      });
    }
  };
  function memoizer() {
    return memo;
  }
  function isBackEdge(ctx, value) {
    const backEdges = ctx[STATE]?.backEdges;
    return backEdges !== void 0 && isRef(value) && backEdges.has(value);
  }
  const error = () => {
    const Sizable = {
      string: { unit: "characters", verb: "to have" },
      file: { unit: "bytes", verb: "to have" },
      array: { unit: "items", verb: "to have" },
      set: { unit: "items", verb: "to have" },
      map: { unit: "entries", verb: "to have" }
    };
    function getSizing(origin) {
      return Sizable[origin] ?? null;
    }
    const FormatDictionary = {
      regex: "input",
      email: "email address",
      url: "URL",
      emoji: "emoji",
      uuid: "UUID",
      uuidv4: "UUIDv4",
      uuidv6: "UUIDv6",
      nanoid: "nanoid",
      guid: "GUID",
      cuid: "cuid",
      cuid2: "cuid2",
      ulid: "ULID",
      xid: "XID",
      ksuid: "KSUID",
      datetime: "ISO datetime",
      date: "ISO date",
      time: "ISO time",
      duration: "ISO duration",
      ipv4: "IPv4 address",
      ipv6: "IPv6 address",
      mac: "MAC address",
      cidrv4: "IPv4 range",
      cidrv6: "IPv6 range",
      base64: "base64-encoded string",
      base64url: "base64url-encoded string",
      json_string: "JSON string",
      e164: "E.164 number",
      currency_code: "currency code",
      credit_card: "credit card number",
      iban: "IBAN",
      jwt: "JWT",
      template_literal: "input"
    };
    const TypeDictionary = {
      // Compatibility: "nan" -> "NaN" for display
      nan: "NaN"
      // All other type names omitted - they fall back to raw values via ?? operator
    };
    function getTypeName(type, input) {
      if (type === "number" && typeof input === "number" && !Number.isFinite(input)) {
        return String(input);
      }
      return TypeDictionary[type] ?? type;
    }
    return (issue2) => {
      switch (issue2.code) {
        case "invalid_type": {
          const expected = getTypeName(issue2.expected);
          const receivedType = parsedType(issue2.input);
          const received = getTypeName(receivedType, issue2.input);
          return `Invalid input: expected ${expected}, received ${received}`;
        }
        case "invalid_value":
          if (issue2.values.length === 1)
            return `Invalid input: expected ${stringifyPrimitive(issue2.values[0])}`;
          return `Invalid option: expected one of ${joinValues(issue2.values, "|")}`;
        case "too_big": {
          const adj = issue2.exact ? "exactly " : issue2.inclusive ? "<=" : "<";
          const sizing = getSizing(issue2.origin);
          if (sizing)
            return `Too big: expected ${issue2.origin ?? "value"} to have ${adj}${issue2.maximum.toString()} ${sizing.unit ?? "elements"}`;
          return `Too big: expected ${issue2.origin ?? "value"} to be ${adj}${issue2.maximum.toString()}`;
        }
        case "too_small": {
          const adj = issue2.exact ? "exactly " : issue2.inclusive ? ">=" : ">";
          const sizing = getSizing(issue2.origin);
          if (sizing) {
            return `Too small: expected ${issue2.origin} to have ${adj}${issue2.minimum.toString()} ${sizing.unit}`;
          }
          return `Too small: expected ${issue2.origin} to be ${adj}${issue2.minimum.toString()}`;
        }
        case "invalid_format": {
          const _issue = issue2;
          if (_issue.format === "starts_with") {
            return `Invalid string: must start with "${_issue.prefix}"`;
          }
          if (_issue.format === "ends_with")
            return `Invalid string: must end with "${_issue.suffix}"`;
          if (_issue.format === "includes")
            return `Invalid string: must include "${_issue.includes}"`;
          if (_issue.format === "regex")
            return `Invalid string: must match pattern ${_issue.pattern}`;
          return `Invalid ${FormatDictionary[_issue.format] ?? issue2.format}`;
        }
        case "not_multiple_of":
          return `Invalid number: must be a multiple of ${issue2.divisor}`;
        case "unrecognized_keys":
          return `Unrecognized key${issue2.keys.length > 1 ? "s" : ""}: ${joinValues(issue2.keys, ", ")}`;
        case "invalid_key":
          return `Invalid key in ${issue2.origin}`;
        case "invalid_union":
          if (issue2.options && Array.isArray(issue2.options) && issue2.options.length > 0) {
            const opts = issue2.options.map((o2) => `'${o2}'`).join(" | ");
            return `Invalid discriminator value. Expected ${opts}`;
          }
          if (issue2.inclusive === false) {
            return "Invalid input: more than one option matched";
          }
          return "Invalid input";
        case "invalid_element":
          return `Invalid value in ${issue2.origin}`;
        default:
          return `Invalid input`;
      }
    };
  };
  function en() {
    return {
      localeError: error()
    };
  }
  var _a;
  class $ZodRegistry {
    constructor() {
      this._map = /* @__PURE__ */ new WeakMap();
      this._idmap = /* @__PURE__ */ new Map();
    }
    add(schema, ..._meta) {
      const meta = _meta[0];
      this._map.set(schema, meta);
      if (meta && typeof meta === "object" && "id" in meta) {
        this._idmap.set(meta.id, schema);
      }
      return this;
    }
    clear() {
      this._map = /* @__PURE__ */ new WeakMap();
      this._idmap = /* @__PURE__ */ new Map();
      return this;
    }
    remove(schema) {
      const meta = this._map.get(schema);
      if (meta && typeof meta === "object" && "id" in meta) {
        this._idmap.delete(meta.id);
      }
      this._map.delete(schema);
      return this;
    }
    get(schema) {
      const p2 = schema._zod.parent;
      if (p2) {
        const pm = { ...this.get(p2) ?? {} };
        delete pm.id;
        const f2 = { ...pm, ...this._map.get(schema) };
        return Object.keys(f2).length ? f2 : void 0;
      }
      return this._map.get(schema);
    }
    has(schema) {
      return this._map.has(schema);
    }
  }
  function registry() {
    return new $ZodRegistry();
  }
  (_a = globalThis).__zod_globalRegistry ?? (_a.__zod_globalRegistry = registry());
  const globalRegistry = globalThis.__zod_globalRegistry;
  function snapshotChecks(def) {
    if (def.checks)
      def.checks = [...def.checks];
    return def;
  }
  // @__NO_SIDE_EFFECTS__
  function _number(Class, params) {
    return new Class(snapshotChecks({ type: "number", checks: [], ...normalizeParams(params) }));
  }
  // @__NO_SIDE_EFFECTS__
  function _int(Class, params) {
    return new Class({
      type: "number",
      check: "number_format",
      abort: false,
      format: "safeint",
      ...normalizeParams(params)
    });
  }
  // @__NO_SIDE_EFFECTS__
  function _boolean(Class, params) {
    return new Class({
      type: "boolean",
      ...normalizeParams(params)
    });
  }
  // @__NO_SIDE_EFFECTS__
  function _unknown(Class) {
    return new Class({
      type: "unknown"
    });
  }
  // @__NO_SIDE_EFFECTS__
  function _never(Class, params) {
    return new Class({
      type: "never",
      ...normalizeParams(params)
    });
  }
  // @__NO_SIDE_EFFECTS__
  function _lt(value, params) {
    return new $ZodCheckLessThan({
      check: "less_than",
      ...normalizeParams(params),
      value,
      inclusive: false
    });
  }
  // @__NO_SIDE_EFFECTS__
  function _lte(value, params) {
    return new $ZodCheckLessThan({
      check: "less_than",
      ...normalizeParams(params),
      value,
      inclusive: true
    });
  }
  // @__NO_SIDE_EFFECTS__
  function _gt(value, params) {
    return new $ZodCheckGreaterThan({
      check: "greater_than",
      ...normalizeParams(params),
      value,
      inclusive: false
    });
  }
  // @__NO_SIDE_EFFECTS__
  function _gte(value, params) {
    return new $ZodCheckGreaterThan({
      check: "greater_than",
      ...normalizeParams(params),
      value,
      inclusive: true
    });
  }
  // @__NO_SIDE_EFFECTS__
  function _multipleOf(value, params) {
    return new $ZodCheckMultipleOf({
      check: "multiple_of",
      ...normalizeParams(params),
      value
    });
  }
  // @__NO_SIDE_EFFECTS__
  function _maxLength(maximum, params) {
    const ch = new $ZodCheckMaxLength({
      check: "max_length",
      ...normalizeParams(params),
      maximum
    });
    return ch;
  }
  // @__NO_SIDE_EFFECTS__
  function _minLength(minimum, params) {
    return new $ZodCheckMinLength({
      check: "min_length",
      ...normalizeParams(params),
      minimum
    });
  }
  // @__NO_SIDE_EFFECTS__
  function _length(length, params) {
    return new $ZodCheckLengthEquals({
      check: "length_equals",
      ...normalizeParams(params),
      length
    });
  }
  // @__NO_SIDE_EFFECTS__
  function _overwrite(tx) {
    return new $ZodCheckOverwrite({
      check: "overwrite",
      tx
    });
  }
  // @__NO_SIDE_EFFECTS__
  function _array(Class, element, params) {
    return new Class({
      type: "array",
      element,
      // get element() {
      //   return element;
      // },
      ...normalizeParams(params)
    });
  }
  // @__NO_SIDE_EFFECTS__
  function _refine(Class, fn, _params) {
    const schema = new Class({
      type: "custom",
      check: "custom",
      fn,
      ...normalizeParams(_params)
    });
    return schema;
  }
  // @__NO_SIDE_EFFECTS__
  function _superRefine(fn, params) {
    const ch = /* @__PURE__ */ _check((payload) => {
      payload.addIssue = (issue$1) => {
        if (typeof issue$1 === "string") {
          payload.issues.push(issue(issue$1, payload.value, ch._zod.def));
        } else {
          const _issue = issue$1;
          if (_issue.fatal)
            _issue.continue = false;
          _issue.code ?? (_issue.code = "custom");
          if (!("input" in _issue))
            _issue.input = payload.value;
          _issue.inst ?? (_issue.inst = ch);
          _issue.continue ?? (_issue.continue = !ch._zod.def.abort);
          payload.issues.push(issue(_issue));
        }
      };
      return fn(payload.value, payload);
    }, params);
    return ch;
  }
  // @__NO_SIDE_EFFECTS__
  function _check(fn, params) {
    const ch = new $ZodCheck({
      check: "custom",
      ...normalizeParams(params)
    });
    ch._zod.check = fn;
    return ch;
  }
  function assignProps(target, ...sources) {
    for (const source of sources) {
      for (const key of Reflect.ownKeys(source)) {
        if (Object.prototype.propertyIsEnumerable.call(source, key)) {
          assignProp(target, key, source[key]);
        }
      }
    }
    return target;
  }
  function initializeContext(params) {
    let target = params?.target ?? "draft-2020-12";
    if (target === "draft-4")
      target = "draft-04";
    if (target === "draft-7")
      target = "draft-07";
    return {
      processors: params.processors ?? {},
      metadataRegistry: params?.metadata ?? globalRegistry,
      target,
      unrepresentable: params?.unrepresentable ?? "throw",
      override: params?.override ?? (() => {
      }),
      io: params?.io ?? "output",
      counter: 0,
      seen: /* @__PURE__ */ new Map(),
      sharedDefsExtractedFor: void 0,
      sharedEmitDoneFor: void 0,
      cycles: params?.cycles ?? "ref",
      reused: params?.reused ?? "inline",
      intersections: [],
      deferred: [],
      external: params?.external ?? void 0
    };
  }
  function handleUnrepresentable(schema, ctx, json, params, message) {
    const result = typeof ctx.unrepresentable === "function" ? ctx.unrepresentable({ zodSchema: schema, path: params.path, message }) : ctx.unrepresentable;
    if (result === "any")
      return false;
    if (result === void 0 || result === "throw")
      throw new Error(message);
    Object.assign(json, result);
    return true;
  }
  function processSchema(schema, ctx, _params = { path: [], schemaPath: [] }) {
    var _a2;
    const def = schema._zod.def;
    const seen = ctx.seen.get(schema);
    if (seen) {
      seen.count++;
      const isCycle = _params.schemaPath.includes(schema);
      if (isCycle) {
        seen.cycle = _params.path;
      }
      return seen.schema;
    }
    const result = { schema: {}, count: 1, cycle: void 0, path: _params.path };
    ctx.seen.set(schema, result);
    ctx.sharedDefsExtractedFor = void 0;
    ctx.sharedEmitDoneFor = void 0;
    const overrideSchema = schema._zod.toJSONSchema?.();
    if (overrideSchema) {
      result.schema = overrideSchema;
    } else {
      const params = {
        ..._params,
        schemaPath: [..._params.schemaPath, schema],
        path: _params.path
      };
      if (schema._zod.processJSONSchema) {
        schema._zod.processJSONSchema(ctx, result.schema, params);
      } else {
        const _json = result.schema;
        const processor = ctx.processors[def.type];
        if (!processor) {
          throw new Error(`[toJSONSchema]: Non-representable type encountered: ${def.type}`);
        }
        processor(schema, ctx, _json, params);
      }
      const parent = schema._zod.parent;
      if (parent) {
        if (!result.ref)
          result.ref = parent;
        processSchema(parent, ctx, params);
        ctx.seen.get(parent).isParent = true;
      }
    }
    const meta = ctx.metadataRegistry.get(schema);
    if (meta)
      assignProps(result.schema, meta);
    if (ctx.io === "input" && isTransforming(schema)) {
      delete result.schema.examples;
      delete result.schema.default;
    }
    if (ctx.io === "input" && "_prefault" in result.schema)
      (_a2 = result.schema).default ?? (_a2.default = result.schema._prefault);
    delete result.schema._prefault;
    const _result = ctx.seen.get(schema);
    return _result.schema;
  }
  function encodeJSONPointerSegment(segment) {
    return segment.replace(/~/g, "~0").replace(/\//g, "~1");
  }
  function extractDefs(ctx, schema) {
    const root2 = ctx.seen.get(schema);
    if (!root2)
      throw new Error("Unprocessed schema. This is a bug in Zod.");
    if (ctx.external && ctx.sharedDefsExtractedFor === ctx.external)
      return;
    const idToSchema = /* @__PURE__ */ new Map();
    for (const entry of ctx.seen.entries()) {
      const id = ctx.metadataRegistry.get(entry[0])?.id;
      if (id) {
        const existing = idToSchema.get(id);
        if (existing && existing !== entry[0]) {
          throw new Error(`Duplicate schema id "${id}" detected during JSON Schema conversion. Two different schemas cannot share the same id when converted together.`);
        }
        idToSchema.set(id, entry[0]);
      }
    }
    const makeURI = (entry) => {
      const defsSegment = ctx.target === "draft-2020-12" ? "$defs" : "definitions";
      if (ctx.external) {
        const externalId = ctx.external.registry.get(entry[0])?.id;
        const uriGenerator = ctx.external.uri ?? ((id2) => id2);
        if (externalId) {
          return { ref: uriGenerator(externalId) };
        }
        const id = entry[1].defId ?? entry[1].schema.id ?? `schema${ctx.counter++}`;
        entry[1].defId = id;
        return { defId: id, ref: `${uriGenerator("__shared")}#/${defsSegment}/${encodeJSONPointerSegment(id)}` };
      }
      const uriPrefix = `#`;
      const defUriPrefix = `${uriPrefix}/${defsSegment}/`;
      if (entry[1] === root2 && !entry[1].schema.id) {
        return { ref: uriPrefix };
      }
      const defId = entry[1].schema.id ?? `__schema${ctx.counter++}`;
      return { defId, ref: defUriPrefix + encodeJSONPointerSegment(defId) };
    };
    const extractToDef = (entry) => {
      if (entry[1].schema.$ref) {
        return;
      }
      const seen = entry[1];
      const { ref, defId } = makeURI(entry);
      seen.def = { ...seen.schema };
      if (defId)
        seen.defId = defId;
      const schema2 = seen.schema;
      for (const key in schema2) {
        delete schema2[key];
      }
      schema2.$ref = ref;
    };
    if (ctx.cycles === "throw") {
      for (const entry of ctx.seen.entries()) {
        const seen = entry[1];
        if (seen.cycle) {
          throw new Error(`Cycle detected: #/${seen.cycle?.join("/")}/<root>

Set the \`cycles\` parameter to \`"ref"\` to resolve cyclical schemas with defs.`);
        }
      }
    }
    for (const entry of ctx.seen.entries()) {
      const seen = entry[1];
      if (schema === entry[0]) {
        extractToDef(entry);
        continue;
      }
      if (ctx.external) {
        const ext = ctx.external.registry.get(entry[0])?.id;
        if (schema !== entry[0] && ext) {
          extractToDef(entry);
          continue;
        }
      }
      const id = ctx.metadataRegistry.get(entry[0])?.id;
      if (id) {
        extractToDef(entry);
        continue;
      }
      if (seen.cycle) {
        extractToDef(entry);
        continue;
      }
      if (seen.count > 1) {
        if (ctx.reused === "ref") {
          extractToDef(entry);
        }
      }
    }
    if (ctx.external)
      ctx.sharedDefsExtractedFor = ctx.external;
  }
  function compactTypeUnion(schema) {
    const options = schema.anyOf;
    if (!Array.isArray(options) || options.length === 0 || schema.type !== void 0)
      return;
    const types = [];
    for (const option of options) {
      if (!option || typeof option !== "object")
        return;
      compactTypeUnion(option);
      const keys2 = Object.keys(option);
      if (keys2.length !== 1 || keys2[0] !== "type")
        return;
      const type = option.type;
      for (const member of Array.isArray(type) ? type : [type]) {
        if (typeof member !== "string")
          return;
        if (!types.includes(member))
          types.push(member);
      }
    }
    delete schema.anyOf;
    schema.type = types.length === 1 ? types[0] : types;
  }
  const FOLDABLE_KEYS = /* @__PURE__ */ new Set(["type", "properties", "required", "additionalProperties"]);
  const UNION_KEYS = ["oneOf", "anyOf"];
  function undeclaredConstraint(member) {
    const extra = member.additionalProperties;
    if (extra === void 0 || extra === false || typeof extra !== "object" || extra === null)
      return null;
    return Object.keys(extra).length ? extra : null;
  }
  function foldObjects(members2) {
    const objects = [];
    for (const member of members2) {
      if (typeof member !== "object" || member.type !== "object")
        return null;
      for (const key in member) {
        if (!FOLDABLE_KEYS.has(key))
          return null;
      }
      objects.push(member);
    }
    const properties = {};
    const required2 = /* @__PURE__ */ new Set();
    for (const object2 of objects) {
      for (const key in object2.properties) {
        if (Object.prototype.hasOwnProperty.call(properties, key))
          continue;
        const parts = [];
        for (const other of objects) {
          const part = other.properties?.[key] ?? undeclaredConstraint(other);
          if (part === null || part === void 0)
            continue;
          if (!parts.some((seen) => JSON.stringify(seen) === JSON.stringify(part)))
            parts.push(part);
        }
        const merged = parts.length === 1 ? parts[0] : foldObjects(parts) ?? { allOf: parts };
        assignProp(properties, key, merged);
      }
      for (const key of object2.required ?? [])
        required2.add(key);
    }
    const folded = { type: "object", properties };
    if (required2.size)
      folded.required = [...required2];
    if (objects.every((object2) => object2.additionalProperties === false)) {
      folded.additionalProperties = false;
    } else {
      const constraints = [];
      for (const object2 of objects) {
        const constraint = undeclaredConstraint(object2);
        if (constraint && !constraints.some((seen) => JSON.stringify(seen) === JSON.stringify(constraint)))
          constraints.push(constraint);
      }
      if (constraints.length === 1)
        folded.additionalProperties = constraints[0];
      else if (constraints.length > 1)
        folded.additionalProperties = { allOf: constraints };
    }
    return folded;
  }
  function foldIntersection(json) {
    const allOf = json.allOf;
    if (!Array.isArray(allOf) || allOf.length < 2)
      return;
    for (const key of FOLDABLE_KEYS)
      if (key in json)
        return;
    const unions = allOf.filter((m2) => UNION_KEYS.some((k) => Array.isArray(m2[k])));
    let folded = null;
    if (!unions.length) {
      folded = foldObjects(allOf);
    } else {
      const union2 = unions[0];
      const keyword = UNION_KEYS.find((k) => Array.isArray(union2[k]));
      if (Object.keys(union2).length !== 1)
        return;
      const rest = allOf.filter((m2) => m2 !== union2);
      const branches = union2[keyword].map((branch) => foldObjects([...rest, branch]));
      if (branches.some((b2) => !b2))
        return;
      folded = { [keyword]: branches };
    }
    if (!folded)
      return;
    delete json.allOf;
    assignProps(json, folded);
  }
  function finalize(ctx, schema) {
    const root2 = ctx.seen.get(schema);
    if (!root2)
      throw new Error("Unprocessed schema. This is a bug in Zod.");
    const flattenRef = (zodSchema) => {
      const seen = ctx.seen.get(zodSchema);
      if (seen.ref === null)
        return;
      const schema2 = seen.def ?? seen.schema;
      const _cached = { ...schema2 };
      const ref = seen.ref;
      seen.ref = null;
      if (ref) {
        flattenRef(ref);
        const refSeen = ctx.seen.get(ref);
        const refSchema = refSeen.schema;
        if (refSchema.$ref && (ctx.target === "draft-07" || ctx.target === "draft-04" || ctx.target === "openapi-3.0")) {
          schema2.allOf = schema2.allOf ?? [];
          schema2.allOf.push(refSchema);
        } else {
          assignProps(schema2, refSchema);
        }
        assignProps(schema2, _cached);
        const isParentRef = zodSchema._zod.parent === ref;
        if (isParentRef) {
          for (const key in schema2) {
            if (key === "$ref" || key === "allOf")
              continue;
            if (!(key in _cached)) {
              delete schema2[key];
            }
          }
        }
        if (refSchema.$ref && refSeen.def) {
          for (const key in schema2) {
            if (key === "$ref" || key === "allOf")
              continue;
            if (key in refSeen.def && JSON.stringify(schema2[key]) === JSON.stringify(refSeen.def[key])) {
              delete schema2[key];
            }
          }
        }
      }
      const parent = zodSchema._zod.parent;
      if (parent && parent !== ref) {
        flattenRef(parent);
        const parentSeen = ctx.seen.get(parent);
        if (parentSeen?.schema.$ref) {
          schema2.$ref = parentSeen.schema.$ref;
          if (parentSeen.def) {
            for (const key in schema2) {
              if (key === "$ref" || key === "allOf")
                continue;
              if (key in parentSeen.def && JSON.stringify(schema2[key]) === JSON.stringify(parentSeen.def[key])) {
                delete schema2[key];
              }
            }
          }
        }
      }
      ctx.override({
        zodSchema,
        jsonSchema: schema2,
        path: seen.path ?? []
      });
    };
    if (!ctx.external || ctx.sharedEmitDoneFor !== ctx.external) {
      for (const entry of [...ctx.seen.entries()].reverse()) {
        flattenRef(entry[0]);
      }
      if (ctx.target !== "openapi-3.0") {
        for (const entry of ctx.seen.entries()) {
          compactTypeUnion(entry[1].def ?? entry[1].schema);
        }
      }
      for (const rewrite of ctx.deferred)
        rewrite();
      if (ctx.intersections.length) {
        const carriers = /* @__PURE__ */ new Map();
        for (const seen of ctx.seen.values()) {
          for (const json of [seen.schema, seen.def]) {
            const allOf = json?.allOf;
            if (!Array.isArray(allOf))
              continue;
            const existing = carriers.get(allOf);
            if (existing)
              existing.push(json);
            else
              carriers.set(allOf, [json]);
          }
        }
        for (const allOf of ctx.intersections) {
          for (const json of carriers.get(allOf) ?? [])
            foldIntersection(json);
        }
      }
    }
    const result = {};
    if (ctx.target === "draft-2020-12") {
      result.$schema = "https://json-schema.org/draft/2020-12/schema";
    } else if (ctx.target === "draft-07") {
      result.$schema = "http://json-schema.org/draft-07/schema#";
    } else if (ctx.target === "draft-04") {
      result.$schema = "http://json-schema.org/draft-04/schema#";
    } else if (ctx.target === "openapi-3.0") ;
    else ;
    if (ctx.external?.uri) {
      const id = ctx.external.registry.get(schema)?.id;
      if (!id)
        throw new Error("Schema is missing an `id` property");
      result.$id = ctx.external.uri(id);
    }
    assignProps(result, root2.defId ? root2.schema : root2.def ?? root2.schema);
    const rootMetaId = ctx.metadataRegistry.get(schema)?.id;
    if (rootMetaId !== void 0 && result.id === rootMetaId)
      delete result.id;
    const defs = ctx.external?.defs ?? {};
    if (!ctx.external || ctx.sharedEmitDoneFor !== ctx.external) {
      for (const entry of ctx.seen.entries()) {
        const seen = entry[1];
        if (seen.def && seen.defId) {
          if (seen.def.id === seen.defId)
            delete seen.def.id;
          assignProp(defs, seen.defId, seen.def);
        }
      }
    }
    if (ctx.external)
      ctx.sharedEmitDoneFor = ctx.external;
    if (ctx.external) ;
    else {
      if (Object.keys(defs).length > 0) {
        if (ctx.target === "draft-2020-12") {
          result.$defs = defs;
        } else {
          result.definitions = defs;
        }
      }
    }
    try {
      const finalized = JSON.parse(JSON.stringify(result));
      Object.defineProperty(finalized, "~standard", {
        value: {
          ...schema["~standard"],
          jsonSchema: {
            input: createStandardJSONSchemaMethod(schema, "input", ctx.processors),
            output: createStandardJSONSchemaMethod(schema, "output", ctx.processors)
          }
        },
        enumerable: false,
        writable: false
      });
      return finalized;
    } catch (_err) {
      throw new Error("Error converting schema to JSON.");
    }
  }
  function isTransforming(_schema, _ctx) {
    const ctx = _ctx ?? { seen: /* @__PURE__ */ new Set() };
    if (ctx.seen.has(_schema))
      return false;
    ctx.seen.add(_schema);
    const def = _schema._zod.def;
    if (def.type === "transform")
      return true;
    if (def.type === "array")
      return isTransforming(def.element, ctx);
    if (def.type === "set")
      return isTransforming(def.valueType, ctx);
    if (def.type === "lazy")
      return isTransforming(def.getter(), ctx);
    if (def.type === "promise" || def.type === "optional" || def.type === "nonoptional" || def.type === "nullable" || def.type === "readonly" || def.type === "default" || def.type === "prefault" || def.type === "catch") {
      return isTransforming(def.innerType, ctx);
    }
    if (def.type === "intersection") {
      return isTransforming(def.left, ctx) || isTransforming(def.right, ctx);
    }
    if (def.type === "record" || def.type === "map") {
      return isTransforming(def.keyType, ctx) || isTransforming(def.valueType, ctx);
    }
    if (def.type === "pipe") {
      if (_schema._zod.traits.has("$ZodCodec"))
        return true;
      return isTransforming(def.in, ctx) || isTransforming(def.out, ctx);
    }
    if (def.type === "object") {
      for (const key in def.shape) {
        if (isTransforming(def.shape[key], ctx))
          return true;
      }
      return false;
    }
    if (def.type === "union") {
      for (const option of def.options) {
        if (isTransforming(option, ctx))
          return true;
      }
      return false;
    }
    if (def.type === "tuple") {
      for (const item of def.items) {
        if (isTransforming(item, ctx))
          return true;
      }
      if (def.rest && isTransforming(def.rest, ctx))
        return true;
      return false;
    }
    return false;
  }
  const createToJSONSchemaMethod = (schema, processors = {}) => (params) => {
    const ctx = initializeContext({ ...params, processors });
    processSchema(schema, ctx);
    extractDefs(ctx, schema);
    return finalize(ctx, schema);
  };
  const createStandardJSONSchemaMethod = (schema, io, processors = {}) => (params) => {
    const { libraryOptions, target } = params ?? {};
    const ctx = initializeContext({ ...libraryOptions ?? {}, target, io, processors });
    processSchema(schema, ctx);
    extractDefs(ctx, schema);
    return finalize(ctx, schema);
  };
  const narrowMin = (agg, key, value) => {
    if (agg[key] === void 0 || value > agg[key])
      agg[key] = value;
  };
  const narrowMax = (agg, key, value) => {
    if (agg[key] === void 0 || value < agg[key])
      agg[key] = value;
  };
  const narrowBoth = (agg, value) => {
    narrowMin(agg, "minimum", value);
    narrowMax(agg, "maximum", value);
  };
  const addDivisor = (agg, value) => {
    agg.multipleOf ?? (agg.multipleOf = []);
    if (!agg.multipleOf.includes(value))
      agg.multipleOf.push(value);
  };
  const addPattern = (agg, pattern) => {
    agg.patterns ?? (agg.patterns = /* @__PURE__ */ new Set());
    agg.patterns.add(pattern);
  };
  const intersectMime = (agg, mime) => {
    agg.mime = agg.mime ? agg.mime.filter((m2) => mime.includes(m2)) : [...mime];
  };
  const setFormat = (agg, format) => {
    agg.format = format;
    if (format.includes("int"))
      agg.isInt = true;
  };
  const minContributor = (agg, def) => narrowMin(agg, "minimum", def.minimum);
  const maxContributor = (agg, def) => narrowMax(agg, "maximum", def.maximum);
  const formatContributor = (ranges) => (agg, def) => {
    setFormat(agg, def.format);
    const [minimum, maximum] = ranges[def.format];
    narrowMin(agg, "minimum", minimum);
    narrowMax(agg, "maximum", maximum);
  };
  const contributors = {
    greater_than: (agg, def) => narrowMin(agg, def.inclusive ? "minimum" : "exclusiveMinimum", def.value),
    less_than: (agg, def) => narrowMax(agg, def.inclusive ? "maximum" : "exclusiveMaximum", def.value),
    multiple_of: (agg, def) => addDivisor(agg, def.value),
    number_format: formatContributor(NUMBER_FORMAT_RANGES),
    bigint_format: formatContributor(BIGINT_FORMAT_RANGES),
    min_length: minContributor,
    max_length: maxContributor,
    length_equals: (agg, def) => narrowBoth(agg, def.length),
    min_size: minContributor,
    max_size: maxContributor,
    size_equals: (agg, def) => narrowBoth(agg, def.size),
    string_format: (agg, def) => {
      setFormat(agg, def.format);
      if (def.pattern)
        addPattern(agg, def.pattern);
      if (def.format === "base64" || def.format === "base64url")
        agg.contentEncoding = def.format;
      if (def.local || def.precision === -1)
        agg.laxFormat = true;
    },
    mime_type: (agg, def) => intersectMime(agg, def.mime)
  };
  function aggregateChecks(schema) {
    const agg = {};
    const def = schema._zod.def;
    const list = schema._zod.traits.has("$ZodCheck") ? [schema, ...def.checks ?? []] : def.checks ?? [];
    for (const ch of list)
      contributors[ch._zod.def.check]?.(agg, ch._zod.def);
    const bag = schema._zod.bag;
    if (bag.minimum !== void 0)
      narrowMin(agg, "minimum", bag.minimum);
    if (bag.exclusiveMinimum !== void 0)
      narrowMin(agg, "exclusiveMinimum", bag.exclusiveMinimum);
    if (bag.maximum !== void 0)
      narrowMax(agg, "maximum", bag.maximum);
    if (bag.exclusiveMaximum !== void 0)
      narrowMax(agg, "exclusiveMaximum", bag.exclusiveMaximum);
    if (bag.multipleOf !== void 0)
      addDivisor(agg, bag.multipleOf);
    if (bag.format !== void 0) {
      agg.format ?? (agg.format = bag.format);
      if (bag.format.includes("int"))
        agg.isInt = true;
    }
    if (bag.mime)
      intersectMime(agg, bag.mime);
    for (const pattern of bag.patterns ?? [])
      addPattern(agg, pattern);
    return agg;
  }
  const numberProcessor = (schema, ctx, _json, params) => {
    const json = _json;
    const { minimum, maximum, multipleOf, exclusiveMaximum, exclusiveMinimum, isInt } = aggregateChecks(schema);
    json.type = isInt ? "integer" : "number";
    const exMin = typeof exclusiveMinimum === "number" && exclusiveMinimum >= (minimum ?? Number.NEGATIVE_INFINITY);
    const exMax = typeof exclusiveMaximum === "number" && exclusiveMaximum <= (maximum ?? Number.POSITIVE_INFINITY);
    const legacy = ctx.target === "draft-04" || ctx.target === "openapi-3.0";
    if (exMin) {
      if (legacy) {
        json.minimum = exclusiveMinimum;
        json.exclusiveMinimum = true;
      } else {
        json.exclusiveMinimum = exclusiveMinimum;
      }
    } else if (typeof minimum === "number") {
      json.minimum = minimum;
    }
    if (exMax) {
      if (legacy) {
        json.maximum = exclusiveMaximum;
        json.exclusiveMaximum = true;
      } else {
        json.exclusiveMaximum = exclusiveMaximum;
      }
    } else if (typeof maximum === "number") {
      json.maximum = maximum;
    }
    if (multipleOf) {
      const divisors = /* @__PURE__ */ new Set();
      for (const divisor of multipleOf) {
        if (Number.isFinite(divisor) && divisor !== 0)
          divisors.add(Math.abs(divisor));
        else
          handleUnrepresentable(schema, ctx, json, params, `A multipleOf divisor of ${divisor} cannot be represented in JSON Schema`);
      }
      const [first, ...rest] = divisors;
      if (first !== void 0)
        json.multipleOf = first;
      if (rest.length)
        json.allOf = [...json.allOf ?? [], ...rest.map((m2) => ({ multipleOf: m2 }))];
    }
  };
  const booleanProcessor = (_schema, _ctx, json, _params) => {
    json.type = "boolean";
  };
  const neverProcessor = (_schema, _ctx, json, _params) => {
    json.not = {};
  };
  const unknownProcessor = (_schema, _ctx, _json, _params) => {
  };
  const enumProcessor = (schema, _ctx, json, _params) => {
    const def = schema._zod.def;
    const values = getEnumValues(def.entries);
    if (values.length === 0) {
      json.not = {};
      return;
    }
    if (values.every((v2) => typeof v2 === "number"))
      json.type = "number";
    if (values.every((v2) => typeof v2 === "string"))
      json.type = "string";
    json.enum = values;
  };
  const customProcessor = (schema, ctx, json, params) => {
    handleUnrepresentable(schema, ctx, json, params, "Custom types cannot be represented in JSON Schema");
  };
  const transformProcessor = (schema, ctx, json, params) => {
    handleUnrepresentable(schema, ctx, json, params, "Transforms cannot be represented in JSON Schema");
  };
  const arrayProcessor = (schema, ctx, _json, params) => {
    const json = _json;
    const def = schema._zod.def;
    const { minimum, maximum } = aggregateChecks(schema);
    if (typeof minimum === "number")
      json.minItems = minimum;
    if (typeof maximum === "number")
      json.maxItems = maximum;
    json.type = "array";
    json.items = processSchema(def.element, ctx, {
      ...params,
      path: [...params.path, "items"]
    });
  };
  function inputOptin(schema) {
    const def = schema._zod.def;
    if (def.type === "pipe" && def.in._zod.traits.has("$ZodTransform")) {
      return inputOptin(def.out);
    }
    if (def.type === "catch") {
      return inputOptin(def.innerType);
    }
    return schema._zod.optin;
  }
  const objectProcessor = (schema, ctx, _json, params) => {
    const json = _json;
    const def = schema._zod.def;
    const shape = def.shape;
    const symbolKeys = Object.getOwnPropertySymbols(shape);
    if (symbolKeys.length && handleUnrepresentable(schema, ctx, json, params, "Symbol keys cannot be represented in JSON Schema")) {
      return;
    }
    json.type = "object";
    json.properties = {};
    for (const key in shape) {
      assignProp(json.properties, key, processSchema(shape[key], ctx, {
        ...params,
        path: [...params.path, "properties", key]
      }));
    }
    const requiredKeys = [];
    for (const key of Object.keys(shape)) {
      const field = def.shape[key];
      if (ctx.io === "input" ? inputOptin(field) === void 0 : field._zod.optout === void 0) {
        requiredKeys.push(key);
      }
    }
    if (requiredKeys.length > 0) {
      json.required = requiredKeys;
    }
    if (def.catchall?._zod.def.type === "never") {
      json.additionalProperties = false;
    } else if (!def.catchall) {
      if (ctx.io === "output")
        json.additionalProperties = false;
    } else if (def.catchall) {
      json.additionalProperties = processSchema(def.catchall, ctx, {
        ...params,
        path: [...params.path, "additionalProperties"]
      });
    }
  };
  const unionProcessor = (schema, ctx, json, params) => {
    const def = schema._zod.def;
    const isExclusive = def.inclusive === false;
    const options = def.options.map((x2, i2) => processSchema(x2, ctx, {
      ...params,
      path: [...params.path, isExclusive ? "oneOf" : "anyOf", i2]
    }));
    if (isExclusive) {
      json.oneOf = options;
    } else {
      json.anyOf = options;
    }
  };
  const intersectionProcessor = (schema, ctx, json, params) => {
    const def = schema._zod.def;
    const a2 = processSchema(def.left, ctx, {
      ...params,
      path: [...params.path, "allOf", 0]
    });
    const b2 = processSchema(def.right, ctx, {
      ...params,
      path: [...params.path, "allOf", 1]
    });
    const isSimpleIntersection = (val) => "allOf" in val && Object.keys(val).length === 1;
    const allOf = [
      ...isSimpleIntersection(a2) ? a2.allOf : [a2],
      ...isSimpleIntersection(b2) ? b2.allOf : [b2]
    ];
    json.allOf = allOf;
    ctx.intersections.push(allOf);
  };
  const nullableProcessor = (schema, ctx, json, params) => {
    const def = schema._zod.def;
    const inner = processSchema(def.innerType, ctx, params);
    const seen = ctx.seen.get(schema);
    if (ctx.target === "openapi-3.0") {
      seen.ref = def.innerType;
      json.nullable = true;
    } else {
      json.anyOf = [inner, { type: "null" }];
    }
  };
  const nonoptionalProcessor = (schema, ctx, _json, params) => {
    const def = schema._zod.def;
    processSchema(def.innerType, ctx, params);
    const seen = ctx.seen.get(schema);
    seen.ref = def.innerType;
  };
  const UNREPRESENTABLE_DEFAULT = /* @__PURE__ */ Symbol();
  function serializeDefaultValue(value, schema, ctx, json, params) {
    let unrepresentable = false;
    const serialized = JSON.stringify(value, (_2, val) => {
      if (typeof val !== "bigint")
        return val;
      unrepresentable = true;
      return null;
    });
    if (!unrepresentable)
      return JSON.parse(serialized);
    handleUnrepresentable(schema, ctx, json, params, "BigInt defaults cannot be represented in JSON Schema");
    return UNREPRESENTABLE_DEFAULT;
  }
  const defaultProcessor = (schema, ctx, json, params) => {
    const def = schema._zod.def;
    processSchema(def.innerType, ctx, params);
    const seen = ctx.seen.get(schema);
    seen.ref = def.innerType;
    const value = serializeDefaultValue(def.defaultValue, schema, ctx, json, params);
    if (value !== UNREPRESENTABLE_DEFAULT)
      json.default = value;
  };
  const prefaultProcessor = (schema, ctx, json, params) => {
    const def = schema._zod.def;
    processSchema(def.innerType, ctx, params);
    const seen = ctx.seen.get(schema);
    seen.ref = def.innerType;
    if (ctx.io !== "input")
      return;
    const value = serializeDefaultValue(def.defaultValue, schema, ctx, json, params);
    if (value !== UNREPRESENTABLE_DEFAULT)
      json._prefault = value;
  };
  const catchProcessor = (schema, ctx, json, params) => {
    const def = schema._zod.def;
    processSchema(def.innerType, ctx, params);
    const seen = ctx.seen.get(schema);
    seen.ref = def.innerType;
    let catchValue;
    try {
      catchValue = def.catchValue(void 0);
    } catch {
      handleUnrepresentable(schema, ctx, json, params, "Dynamic catch values are not supported in JSON Schema");
      return;
    }
    json.default = catchValue;
  };
  const pipeProcessor = (schema, ctx, _json, params) => {
    const def = schema._zod.def;
    const inIsTransform = def.in._zod.traits.has("$ZodTransform");
    const innerType = ctx.io === "input" ? inIsTransform ? def.out : def.in : def.out;
    processSchema(innerType, ctx, params);
    const seen = ctx.seen.get(schema);
    seen.ref = innerType;
  };
  const readonlyProcessor = (schema, ctx, json, params) => {
    const def = schema._zod.def;
    processSchema(def.innerType, ctx, params);
    const seen = ctx.seen.get(schema);
    seen.ref = def.innerType;
    json.readOnly = true;
  };
  const optionalProcessor = (schema, ctx, _json, params) => {
    const def = schema._zod.def;
    processSchema(def.innerType, ctx, params);
    const seen = ctx.seen.get(schema);
    seen.ref = def.innerType;
  };
  const _installedErrorProtos = /* @__PURE__ */ new WeakSet([Object.prototype, Error.prototype]);
  function _lazyMethod(proto, key, make) {
    Object.defineProperty(proto, key, {
      configurable: true,
      enumerable: false,
      get() {
        const value = make(this);
        Object.defineProperty(this, key, { value, configurable: true, writable: true });
        return value;
      },
      set(value) {
        Object.defineProperty(this, key, { value, configurable: true, writable: true });
      }
    });
  }
  const initializer = (inst, issues) => {
    $ZodError.init(inst, issues);
    inst.name = "ZodError";
    const proto = Object.getPrototypeOf(inst);
    if (_installedErrorProtos.has(proto))
      return;
    _installedErrorProtos.add(proto);
    _lazyMethod(proto, "format", (self2) => (mapper) => formatError(self2, mapper));
    _lazyMethod(proto, "flatten", (self2) => (mapper) => flattenError(self2, mapper));
    _lazyMethod(proto, "addIssue", (self2) => (issue2) => {
      self2.issues.push(issue2);
      self2.message = JSON.stringify(self2.issues, jsonStringifyReplacer, 2);
    });
    _lazyMethod(proto, "addIssues", (self2) => (issues2) => {
      self2.issues.push(...issues2);
      self2.message = JSON.stringify(self2.issues, jsonStringifyReplacer, 2);
    });
    Object.defineProperty(proto, "isEmpty", {
      configurable: true,
      enumerable: false,
      get() {
        return this.issues.length === 0;
      }
    });
  };
  const ZodRealError = /* @__PURE__ */ $constructor("ZodError", initializer, void 0, {
    Parent: Error
  });
  const parse = /* @__PURE__ */ _parse(ZodRealError);
  const parseAsync = /* @__PURE__ */ _parseAsync(ZodRealError);
  const safeParse = /* @__PURE__ */ _safeParse(ZodRealError);
  const safeParseAsync = /* @__PURE__ */ _safeParseAsync(ZodRealError);
  const encode = /* @__PURE__ */ _encode(ZodRealError);
  const decode = /* @__PURE__ */ _decode(ZodRealError);
  const encodeAsync = /* @__PURE__ */ _encodeAsync(ZodRealError);
  const decodeAsync = /* @__PURE__ */ _decodeAsync(ZodRealError);
  const safeEncode = /* @__PURE__ */ _safeEncode(ZodRealError);
  const safeDecode = /* @__PURE__ */ _safeDecode(ZodRealError);
  const safeEncodeAsync = /* @__PURE__ */ _safeEncodeAsync(ZodRealError);
  const safeDecodeAsync = /* @__PURE__ */ _safeDecodeAsync(ZodRealError);
  function _ensureDefaultLocale() {
    if (!globalConfig.localeError)
      config(en());
  }
  function _ensureDefaultMemoizer() {
    if (!globalConfig.memoizer)
      config({ memoizer: memoizer() });
  }
  const ZodType = /* @__PURE__ */ $constructor("ZodType", (inst, def) => {
    _ensureDefaultLocale();
    $ZodType.init(inst, def);
    inst.def = def;
    inst.type = def.type;
    return inst;
  }, {
    check(...chks) {
      const def = this.def;
      return this.clone(mergeDefs(def, {
        checks: [
          ...def.checks ?? [],
          ...chks.map((ch) => typeof ch === "function" ? { _zod: { check: ch, def: { check: "custom" }, onattach: [] } } : ch)
        ]
      }), { parent: true });
    },
    with(...chks) {
      return this.check(...chks);
    },
    clone(def, params) {
      return clone(this, def, params);
    },
    brand() {
      return this;
    },
    register(reg, meta) {
      reg.add(this, meta);
      return this;
    },
    refine(check, params) {
      return this.check(refine(check, params));
    },
    superRefine(refinement, params) {
      return this.check(superRefine(refinement, params));
    },
    overwrite(fn) {
      return this.check(/* @__PURE__ */ _overwrite(fn));
    },
    optional() {
      return optional(this);
    },
    exactOptional() {
      return exactOptional(this);
    },
    nullable() {
      return nullable(this);
    },
    nullish() {
      return optional(nullable(this));
    },
    nonoptional(params) {
      return nonoptional(this, params);
    },
    array() {
      return array(this);
    },
    or(arg) {
      return union([this, arg]);
    },
    and(arg) {
      return intersection(this, arg);
    },
    transform(tx) {
      return pipe(this, transform(tx));
    },
    default(d2) {
      return _default(this, d2);
    },
    prefault(d2) {
      return prefault(this, d2);
    },
    catch(params) {
      return _catch(this, params);
    },
    pipe(target) {
      return pipe(this, target);
    },
    readonly() {
      return readonly(this);
    },
    describe(description) {
      const cl = this.clone();
      globalRegistry.add(cl, { description });
      return cl;
    },
    meta(...args) {
      if (args.length === 0)
        return globalRegistry.get(this);
      const cl = this.clone();
      globalRegistry.add(cl, args[0]);
      return cl;
    },
    isOptional() {
      return this.safeParse(void 0).success;
    },
    isNullable() {
      return this.safeParse(null).success;
    },
    apply(fn, ...args) {
      return args.length === 0 ? fn(this) : fn(this, ...args);
    },
    // Overrides core's `~standard` to add `jsonSchema`. Must stay a prototype entry: redefining it per instance demotes instances to dictionary mode.
    get "~standard"() {
      return hide(this, "~standard", {
        ...standardProps(this),
        jsonSchema: {
          input: createStandardJSONSchemaMethod(this, "input"),
          output: createStandardJSONSchemaMethod(this, "output")
        }
      });
    },
    set "~standard"(value) {
      own(this, "~standard", value);
    },
    parse: function _parse2(data, params) {
      return parse(this, data, params, { callee: _parse2 });
    },
    parseAsync: async function _parseAsync2(data, params) {
      return await parseAsync(this, data, params, { callee: _parseAsync2 });
    },
    safeParse(data, params) {
      return safeParse(this, data, params);
    },
    async safeParseAsync(data, params) {
      return safeParseAsync(this, data, params);
    },
    // `spa` is an alias: same function object as `safeParseAsync`, as before.
    get spa() {
      return this?.safeParseAsync;
    },
    set spa(value) {
      own(this, "spa", value);
    },
    validate(data, params) {
      return validate(this, data, params);
    },
    validateAsync(data, params) {
      return validateAsync$1(this, data, params);
    },
    encode: function _encode2(data, params) {
      return encode(this, data, params, { callee: _encode2 });
    },
    decode: function _decode2(data, params) {
      return decode(this, data, params, { callee: _decode2 });
    },
    encodeAsync: async function _encodeAsync2(data, params) {
      return await encodeAsync(this, data, params, { callee: _encodeAsync2 });
    },
    decodeAsync: async function _decodeAsync2(data, params) {
      return await decodeAsync(this, data, params, { callee: _decodeAsync2 });
    },
    safeEncode(data, params) {
      return safeEncode(this, data, params);
    },
    safeDecode(data, params) {
      return safeDecode(this, data, params);
    },
    async safeEncodeAsync(data, params) {
      return safeEncodeAsync(this, data, params);
    },
    async safeDecodeAsync(data, params) {
      return safeDecodeAsync(this, data, params);
    },
    toJSONSchema(params) {
      return createToJSONSchemaMethod(this, {})(params);
    },
    // Reads through to the registry on every access, so it must not cache.
    get description() {
      return globalRegistry.get(this)?.description;
    },
    // No setter: `schema._def = x` throws, as it did when `_def` was a non-writable own property.
    get _def() {
      return this._zod.def;
    }
  });
  const ZodNumber = /* @__PURE__ */ $constructor(
    "ZodNumber",
    (inst, def) => {
      $ZodNumber.init(inst, def);
      ZodType.init(inst, def);
      inst._zod.processJSONSchema = (ctx, json, params) => numberProcessor(inst, ctx, json, params);
      inst.isFinite = true;
    },
    /* @__PURE__ */ derived({
      minValue: (inst) => {
        const { minimum, exclusiveMinimum } = aggregateChecks(inst);
        return Math.max(minimum ?? Number.NEGATIVE_INFINITY, exclusiveMinimum ?? Number.NEGATIVE_INFINITY);
      },
      maxValue: (inst) => {
        const { maximum, exclusiveMaximum } = aggregateChecks(inst);
        return Math.min(maximum ?? Number.POSITIVE_INFINITY, exclusiveMaximum ?? Number.POSITIVE_INFINITY);
      },
      isInt: (inst) => {
        const { isInt, multipleOf } = aggregateChecks(inst);
        return !!isInt || !!multipleOf?.some(Number.isSafeInteger);
      },
      format: (inst) => aggregateChecks(inst).format ?? null
    }, {
      gt(value, params) {
        return this.check(/* @__PURE__ */ _gt(value, params));
      },
      gte(value, params) {
        return this.check(/* @__PURE__ */ _gte(value, params));
      },
      min(value, params) {
        return this.check(/* @__PURE__ */ _gte(value, params));
      },
      lt(value, params) {
        return this.check(/* @__PURE__ */ _lt(value, params));
      },
      lte(value, params) {
        return this.check(/* @__PURE__ */ _lte(value, params));
      },
      max(value, params) {
        return this.check(/* @__PURE__ */ _lte(value, params));
      },
      int(params) {
        return this.check(int(params));
      },
      safe(params) {
        return this.check(int(params));
      },
      positive(params) {
        return this.check(/* @__PURE__ */ _gt(0, params));
      },
      nonnegative(params) {
        return this.check(/* @__PURE__ */ _gte(0, params));
      },
      negative(params) {
        return this.check(/* @__PURE__ */ _lt(0, params));
      },
      nonpositive(params) {
        return this.check(/* @__PURE__ */ _lte(0, params));
      },
      multipleOf(value, params) {
        return this.check(/* @__PURE__ */ _multipleOf(value, params));
      },
      step(value, params) {
        return this.check(/* @__PURE__ */ _multipleOf(value, params));
      },
      finite() {
        return this;
      }
    })
  );
  function number(params) {
    return /* @__PURE__ */ _number(ZodNumber, params);
  }
  const ZodNumberFormat = /* @__PURE__ */ $constructor("ZodNumberFormat", (inst, def) => {
    $ZodNumberFormat.init(inst, def);
    ZodNumber.init(inst, def);
  });
  function int(params) {
    return /* @__PURE__ */ _int(ZodNumberFormat, params);
  }
  const ZodBoolean = /* @__PURE__ */ $constructor("ZodBoolean", (inst, def) => {
    $ZodBoolean.init(inst, def);
    ZodType.init(inst, def);
    inst._zod.processJSONSchema = (ctx, json, params) => booleanProcessor(inst, ctx, json);
  });
  function boolean(params) {
    return /* @__PURE__ */ _boolean(ZodBoolean, params);
  }
  const ZodUnknown = /* @__PURE__ */ $constructor("ZodUnknown", (inst, def) => {
    $ZodUnknown.init(inst, def);
    ZodType.init(inst, def);
    inst._zod.processJSONSchema = (ctx, json, params) => unknownProcessor();
  });
  function unknown() {
    return /* @__PURE__ */ _unknown(ZodUnknown);
  }
  const ZodNever = /* @__PURE__ */ $constructor("ZodNever", (inst, def) => {
    $ZodNever.init(inst, def);
    ZodType.init(inst, def);
    inst._zod.processJSONSchema = (ctx, json, params) => neverProcessor(inst, ctx, json);
  });
  function never(params) {
    return /* @__PURE__ */ _never(ZodNever, params);
  }
  const ZodArray = /* @__PURE__ */ $constructor("ZodArray", (inst, def) => {
    _ensureDefaultMemoizer();
    $ZodArray.init(inst, def);
    ZodType.init(inst, def);
    inst._zod.processJSONSchema = (ctx, json, params) => arrayProcessor(inst, ctx, json, params);
    inst.element = def.element;
  }, {
    min(n2, params) {
      return this.check(/* @__PURE__ */ _minLength(n2, params));
    },
    nonempty(params) {
      return this.check(/* @__PURE__ */ _minLength(1, params));
    },
    max(n2, params) {
      return this.check(/* @__PURE__ */ _maxLength(n2, params));
    },
    length(n2, params) {
      return this.check(/* @__PURE__ */ _length(n2, params));
    },
    unwrap() {
      return this.element;
    }
  });
  function array(element, params) {
    return /* @__PURE__ */ _array(ZodArray, element, params);
  }
  const ZodObject = /* @__PURE__ */ $constructor("ZodObject", (inst, def) => {
    _ensureDefaultMemoizer();
    $ZodObjectJIT.init(inst, def);
    ZodType.init(inst, def);
    inst._zod.processJSONSchema = (ctx, json, params) => objectProcessor(inst, ctx, json, params);
    installLazyProp(inst, "shape", (self2) => self2._zod.def.shape, false);
  }, {
    keyof() {
      return _enum(Object.keys(this._zod.def.shape));
    },
    catchall(catchall) {
      return this.clone(mergeDefs(this._zod.def, { catchall }));
    },
    passthrough() {
      return this.clone(mergeDefs(this._zod.def, { catchall: unknown() }));
    },
    loose() {
      return this.clone(mergeDefs(this._zod.def, { catchall: unknown() }));
    },
    strict() {
      return this.clone(mergeDefs(this._zod.def, { catchall: never() }));
    },
    strip() {
      return this.clone(mergeDefs(this._zod.def, { catchall: void 0 }));
    },
    extend(incoming) {
      return extend(this, incoming);
    },
    safeExtend(incoming) {
      return safeExtend(this, incoming);
    },
    merge(other) {
      return merge(this, other);
    },
    pick(mask) {
      return pick(this, mask);
    },
    omit(mask) {
      return omit(this, mask);
    },
    partial(...args) {
      return partial(ZodOptional, this, args[0]);
    },
    exactPartial(...args) {
      return partial(ZodExactOptional, this, args[0], "exactPartial");
    },
    required(...args) {
      return required(ZodNonOptional, this, args[0]);
    }
  });
  function object(shape, params) {
    const def = {
      type: "object",
      shape: shape ?? {},
      ...normalizeParams(params)
    };
    return new ZodObject(def);
  }
  function strictObject(shape, params) {
    return new ZodObject({
      type: "object",
      shape,
      catchall: never(),
      ...normalizeParams(params)
    });
  }
  const ZodUnion = /* @__PURE__ */ $constructor("ZodUnion", (inst, def) => {
    $ZodUnion.init(inst, def);
    ZodType.init(inst, def);
    inst._zod.processJSONSchema = (ctx, json, params) => unionProcessor(inst, ctx, json, params);
    inst.options = def.options;
  });
  function union(options, params) {
    return new ZodUnion({
      type: "union",
      options,
      ...normalizeParams(params)
    });
  }
  const ZodIntersection = /* @__PURE__ */ $constructor("ZodIntersection", (inst, def) => {
    $ZodIntersection.init(inst, def);
    ZodType.init(inst, def);
    inst._zod.processJSONSchema = (ctx, json, params) => intersectionProcessor(inst, ctx, json, params);
  });
  function intersection(left, right) {
    return new ZodIntersection({
      type: "intersection",
      left,
      right
    });
  }
  const ZodEnum = /* @__PURE__ */ $constructor("ZodEnum", (inst, def) => {
    $ZodEnum.init(inst, def);
    ZodType.init(inst, def);
    inst._zod.processJSONSchema = (ctx, json, params) => enumProcessor(inst, ctx, json);
    inst.enum = def.entries;
    inst.options = [...inst._zod.values];
    const keys2 = new Set(Object.keys(def.entries));
    inst.extract = (values, params) => {
      const newEntries = {};
      for (const value of values) {
        if (keys2.has(value)) {
          newEntries[value] = def.entries[value];
        } else
          throw new Error(`Key ${value} not found in enum`);
      }
      return new ZodEnum({
        ...def,
        checks: [],
        ...normalizeParams(params),
        entries: newEntries
      });
    };
    inst.exclude = (values, params) => {
      const newEntries = { ...def.entries };
      for (const value of values) {
        if (keys2.has(value)) {
          delete newEntries[value];
        } else
          throw new Error(`Key ${value} not found in enum`);
      }
      return new ZodEnum({
        ...def,
        checks: [],
        ...normalizeParams(params),
        entries: newEntries
      });
    };
  });
  function _enum(values, params) {
    const entries = Array.isArray(values) ? Object.fromEntries(values.map((v2) => [v2, v2])) : values;
    return new ZodEnum({
      type: "enum",
      entries,
      ...normalizeParams(params)
    });
  }
  const ZodTransform = /* @__PURE__ */ $constructor("ZodTransform", (inst, def) => {
    _ensureDefaultMemoizer();
    $ZodTransform.init(inst, def);
    ZodType.init(inst, def);
    inst._zod.processJSONSchema = (ctx, json, params) => transformProcessor(inst, ctx, json, params);
    inst._zod.parse = (payload, _ctx) => {
      if (_ctx.direction === "backward") {
        throw new $ZodEncodeError(inst.constructor.name);
      }
      payload.addIssue = (issue$1) => {
        if (typeof issue$1 === "string") {
          payload.issues.push(issue(issue$1, payload.value, def));
        } else {
          const _issue = issue$1;
          if (_issue.fatal)
            _issue.continue = false;
          _issue.code ?? (_issue.code = "custom");
          if (!("input" in _issue))
            _issue.input = payload.value;
          _issue.inst ?? (_issue.inst = inst);
          payload.issues.push(issue(_issue));
        }
      };
      const output = def.transform(payload.value, payload);
      if (output instanceof Promise) {
        return output.then((output2) => {
          payload.value = output2;
          return payload;
        });
      }
      payload.value = output;
      return payload;
    };
  });
  function transform(fn) {
    return new ZodTransform({
      type: "transform",
      transform: fn
    });
  }
  const ZodOptional = /* @__PURE__ */ $constructor("ZodOptional", (inst, def) => {
    $ZodOptional.init(inst, def);
    ZodType.init(inst, def);
    inst._zod.processJSONSchema = (ctx, json, params) => optionalProcessor(inst, ctx, json, params);
    inst.unwrap = () => inst._zod.def.innerType;
  });
  function optional(innerType) {
    return new ZodOptional({
      type: "optional",
      innerType
    });
  }
  const ZodExactOptional = /* @__PURE__ */ $constructor("ZodExactOptional", (inst, def) => {
    $ZodExactOptional.init(inst, def);
    ZodType.init(inst, def);
    inst._zod.processJSONSchema = (ctx, json, params) => optionalProcessor(inst, ctx, json, params);
    inst.unwrap = () => inst._zod.def.innerType;
  });
  function exactOptional(innerType) {
    return new ZodExactOptional({
      type: "optional",
      innerType
    });
  }
  const ZodNullable = /* @__PURE__ */ $constructor("ZodNullable", (inst, def) => {
    $ZodNullable.init(inst, def);
    ZodType.init(inst, def);
    inst._zod.processJSONSchema = (ctx, json, params) => nullableProcessor(inst, ctx, json, params);
    inst.unwrap = () => inst._zod.def.innerType;
  });
  function nullable(innerType) {
    return new ZodNullable({
      type: "nullable",
      innerType
    });
  }
  const ZodDefault = /* @__PURE__ */ $constructor("ZodDefault", (inst, def) => {
    $ZodDefault.init(inst, def);
    ZodType.init(inst, def);
    inst._zod.processJSONSchema = (ctx, json, params) => defaultProcessor(inst, ctx, json, params);
    inst.unwrap = () => inst._zod.def.innerType;
    inst.removeDefault = inst.unwrap;
  });
  function _default(innerType, defaultValue) {
    return new ZodDefault({
      type: "default",
      innerType,
      get defaultValue() {
        return typeof defaultValue === "function" ? defaultValue() : shallowClone(defaultValue);
      }
    });
  }
  const ZodPrefault = /* @__PURE__ */ $constructor("ZodPrefault", (inst, def) => {
    $ZodPrefault.init(inst, def);
    ZodType.init(inst, def);
    inst._zod.processJSONSchema = (ctx, json, params) => prefaultProcessor(inst, ctx, json, params);
    inst.unwrap = () => inst._zod.def.innerType;
  });
  function prefault(innerType, defaultValue) {
    return new ZodPrefault({
      type: "prefault",
      innerType,
      get defaultValue() {
        return typeof defaultValue === "function" ? defaultValue() : shallowClone(defaultValue);
      }
    });
  }
  const ZodNonOptional = /* @__PURE__ */ $constructor("ZodNonOptional", (inst, def) => {
    $ZodNonOptional.init(inst, def);
    ZodType.init(inst, def);
    inst._zod.processJSONSchema = (ctx, json, params) => nonoptionalProcessor(inst, ctx, json, params);
    inst.unwrap = () => inst._zod.def.innerType;
  });
  function nonoptional(innerType, params) {
    return new ZodNonOptional({
      type: "nonoptional",
      innerType,
      ...normalizeParams(params)
    });
  }
  const ZodCatch = /* @__PURE__ */ $constructor("ZodCatch", (inst, def) => {
    $ZodCatch.init(inst, def);
    ZodType.init(inst, def);
    inst._zod.processJSONSchema = (ctx, json, params) => catchProcessor(inst, ctx, json, params);
    inst.unwrap = () => inst._zod.def.innerType;
    inst.removeCatch = inst.unwrap;
  });
  function _catch(innerType, catchValue) {
    return new ZodCatch({
      type: "catch",
      innerType,
      catchValue: typeof catchValue === "function" ? catchValue : constantCatch(catchValue)
    });
  }
  const ZodPipe = /* @__PURE__ */ $constructor("ZodPipe", (inst, def) => {
    $ZodPipe.init(inst, def);
    ZodType.init(inst, def);
    inst._zod.processJSONSchema = (ctx, json, params) => pipeProcessor(inst, ctx, json, params);
    inst.in = def.in;
    inst.out = def.out;
  });
  function pipe(in_, out) {
    return new ZodPipe({
      type: "pipe",
      in: in_,
      out
      // ...util.normalizeParams(params),
    });
  }
  const ZodReadonly = /* @__PURE__ */ $constructor("ZodReadonly", (inst, def) => {
    $ZodReadonly.init(inst, def);
    ZodType.init(inst, def);
    inst._zod.processJSONSchema = (ctx, json, params) => readonlyProcessor(inst, ctx, json, params);
    inst.unwrap = () => inst._zod.def.innerType;
  });
  function readonly(innerType) {
    return new ZodReadonly({
      type: "readonly",
      innerType
    });
  }
  const ZodCustom = /* @__PURE__ */ $constructor("ZodCustom", (inst, def) => {
    $ZodCustom.init(inst, def);
    ZodType.init(inst, def);
    inst._zod.processJSONSchema = (ctx, json, params) => customProcessor(inst, ctx, json, params);
  });
  function refine(fn, _params = {}) {
    return /* @__PURE__ */ _refine(ZodCustom, fn, _params);
  }
  function superRefine(fn, params) {
    return /* @__PURE__ */ _superRefine(fn, params);
  }
  const HAT_COLORS = [
    "blue",
    "green",
    "red",
    "pink",
    "yellow",
    "userColor1",
    "userColor2",
    "userColor3",
    "userColor4"
  ];
  const HAT_DEFAULT_SHAPE = "default";
  const HAT_SHAPES = [
    HAT_DEFAULT_SHAPE,
    "bolt",
    "curve",
    "fox",
    "frame",
    "play",
    "wing",
    "hole",
    "ex",
    "crosshairs",
    "eye"
  ];
  const HAT_COLOR_PENALTY = 1;
  const HAT_SHAPE_PENALTY = 1;
  const colorSwitches = object({
    blue: boolean(),
    green: boolean(),
    red: boolean(),
    pink: boolean(),
    yellow: boolean(),
    userColor1: boolean(),
    userColor2: boolean(),
    userColor3: boolean(),
    userColor4: boolean()
  });
  const shapeSwitches = object({
    bolt: boolean(),
    curve: boolean(),
    fox: boolean(),
    frame: boolean(),
    play: boolean(),
    wing: boolean(),
    hole: boolean(),
    ex: boolean(),
    crosshairs: boolean(),
    eye: boolean()
  });
  const HAT_STABILITY_CHOICES = ["greedy", "balanced", "stable"];
  const hatsSettingsSchema = strictObject({
    enabled: boolean(),
    showOnStart: boolean(),
    colors: colorSwitches,
    shapes: shapeSwitches,
    /** Percent added to a hat's size; VS Code's own span is wider than anyone needs. */
    sizeAdjustment: number().int().min(-90).max(300),
    /** Percent of the font size the hat moves up; positive is up, as in VS Code. */
    verticalOffset: number().int().min(-100).max(100),
    /** Absent is `DEFAULT_HAT_STABILITY`; saved apart from the rest of the row (`settingsStore.ts`). */
    stability: _enum(HAT_STABILITY_CHOICES).optional()
  });
  const DEFAULT_HATS = {
    enabled: true,
    showOnStart: true,
    colors: {
      blue: true,
      green: true,
      red: true,
      pink: true,
      yellow: true,
      userColor1: false,
      userColor2: false,
      userColor3: false,
      userColor4: false
    },
    shapes: {
      bolt: false,
      curve: false,
      fox: false,
      frame: false,
      play: false,
      wing: false,
      hole: false,
      ex: false,
      crosshairs: false,
      eye: false
    },
    sizeAdjustment: 0,
    verticalOffset: 0
  };
  const HAT_GREY = "default";
  function hatStyleMap(settings2) {
    const colors = [HAT_GREY, ...HAT_COLORS.filter((color) => settings2.colors[color])];
    const shapes = HAT_SHAPES.filter(
      (shape) => shape !== HAT_DEFAULT_SHAPE && settings2.shapes[shape]
    );
    const penaltyOf = (color) => color === HAT_GREY ? 0 : HAT_COLOR_PENALTY;
    const map = {};
    for (const color of colors) map[color] = { penalty: penaltyOf(color) };
    for (const color of colors)
      for (const shape of shapes)
        map[`${color}-${shape}`] = { penalty: penaltyOf(color) + HAT_SHAPE_PENALTY };
    return map;
  }
  function parseHatStyle(name) {
    const [color, shape = HAT_DEFAULT_SHAPE, ...extra] = name.split("-");
    const colorKnown = color === HAT_GREY || HAT_COLORS.some((known) => known === color);
    const shapeKnown = HAT_SHAPES.some((known) => known === shape);
    if (!colorKnown || !shapeKnown || extra.length > 0) return null;
    return { color, shape };
  }
  const HAT_COLOR_KEYS = {
    blue: "b",
    green: "g",
    red: "r",
    pink: "k",
    yellow: "y",
    userColor1: "n",
    userColor2: "a",
    userColor3: "u",
    userColor4: "v"
  };
  const HAT_SHAPE_KEYS = {
    bolt: "o",
    curve: "c",
    fox: "f",
    frame: "m",
    play: "p",
    wing: "w",
    hole: "h",
    ex: "x",
    crosshairs: "s",
    eye: "e"
  };
  function hatStyleKeys(name) {
    const style = parseHatStyle(name);
    if (!style) return "";
    const color = style.color === HAT_GREY ? "" : HAT_COLOR_KEYS[style.color].toUpperCase();
    const shape = style.shape === HAT_DEFAULT_SHAPE ? "" : HAT_SHAPE_KEYS[style.shape].toUpperCase();
    return color + shape;
  }
  const HAT_ACTIONS = ["take", "copy", "bring", "point", "follow", "chuck", "change"];
  const HAT_ACTION_KEYS = {
    take: "",
    copy: "c",
    bring: "b",
    point: "p",
    follow: "o",
    chuck: "x",
    change: "g"
  };
  const HAT_WRITING_ACTIONS = ["chuck", "change"];
  function hatWrites(action) {
    return HAT_WRITING_ACTIONS.includes(action);
  }
  function resolveHatKeys(typed, hats) {
    const chars = [...typed];
    let color = HAT_GREY;
    let shape = HAT_DEFAULT_SHAPE;
    let at = 0;
    const first = chars[at];
    const colorName = HAT_COLORS.find((name2) => HAT_COLOR_KEYS[name2].toUpperCase() === first);
    if (colorName) {
      color = colorName;
      at += 1;
    }
    const second = chars[at];
    const shapeName = HAT_SHAPES.find(
      (name2) => name2 !== HAT_DEFAULT_SHAPE && HAT_SHAPE_KEYS[name2].toUpperCase() === second
    );
    if (shapeName) {
      shape = shapeName;
      at += 1;
    }
    const char = chars[at];
    if (char === void 0) return { kind: "more" };
    if (chars.length > at + 1 || char !== char.toLowerCase()) return { kind: "none" };
    const name = shape === HAT_DEFAULT_SHAPE ? color : `${color}-${shape}`;
    const found = hats.find((hat) => hat.style === name && hat.grapheme === char);
    return found ? { kind: "hat", hat: found } : { kind: "none" };
  }
  function hatSize(fontSizePx, sizeAdjustment) {
    return Math.max(2, Math.round(fontSizePx * (100 + sizeAdjustment) / 100));
  }
  function hatLift(fontSizePx, verticalOffset) {
    return Math.round(fontSizePx * verticalOffset / 100);
  }
  function hatKeyOf(press) {
    if (press.meta) return null;
    const latin = /^[A-Za-z]$/.test(press.key);
    const physical = /^Key([A-Z])$/.exec(press.code)?.[1]?.toLowerCase();
    const letter = latin ? press.key.toLowerCase() : physical;
    if (press.ctrl && !press.alt) return letter ? { kind: "action", letter } : null;
    if ([...press.key].length !== 1) return null;
    if (latin) return press.alt ? null : { kind: "char", char: press.key };
    if (new RegExp("\\p{L}", "u").test(press.key) && !press.alt)
      return physical ? { kind: "char", char: press.shift ? physical.toUpperCase() : physical } : null;
    return { kind: "char", char: press.key };
  }
  function hatModeStep(taking, press, hats) {
    if (press.key === "Escape") return { kind: "leave" };
    if (press.key === "Backspace")
      return { kind: "wait", taking: { ...taking, typed: [...taking.typed].slice(0, -1).join("") } };
    const key = hatKeyOf(press);
    if (!key) return { kind: "ignore" };
    if (key.kind === "action") {
      const action = HAT_ACTIONS.find(
        (named) => HAT_ACTION_KEYS[named] !== "" && HAT_ACTION_KEYS[named] === key.letter
      );
      return action && taking.typed === "" ? { kind: "wait", taking: { action, typed: "" } } : { kind: "ignore" };
    }
    const typed = taking.typed + key.char;
    const found = resolveHatKeys(typed, hats);
    if (found.kind === "more") return { kind: "wait", taking: { ...taking, typed } };
    if (found.kind === "none") return { kind: "none", keys: typed, taking: { ...taking, typed: "" } };
    return { kind: "hat", hat: found.hat, action: taking.action };
  }
  const SOURCE_LANGUAGE = "en";
  let language$1 = SOURCE_LANGUAGE;
  function currentLanguage() {
    return language$1;
  }
  const listeners = /* @__PURE__ */ new Set();
  function setCurrentLanguage(tag) {
    if (tag === language$1) return;
    language$1 = tag;
    for (const listener of listeners) listener(tag);
  }
  function hatsActionBring() {
    switch (currentLanguage()) {
      case "ar":
        return `إحضار`;
      case "de":
        return `Holen`;
      case "es":
        return `Traer`;
      case "fr":
        return `Amener`;
      case "ja":
        return `持ってくる`;
      case "ko":
        return `가져오기`;
      case "pt-BR":
        return `Trazer`;
      case "ru":
        return `Перенести`;
      case "vi":
        return `Đưa vào`;
      case "zh-Hans":
        return `带入`;
      case "zh-Hant":
        return `帶入`;
      case "en-XA":
        return `[Ɓŕîñĝ ~~]`;
      case "ar-XB":
        return `‮Bring‬`;
    }
    return `Bring`;
  }
  function hatsActionChange() {
    switch (currentLanguage()) {
      case "ar":
        return `تغيير`;
      case "de":
        return `Ändern`;
      case "es":
        return `Cambiar`;
      case "fr":
        return `Changer`;
      case "ja":
        return `変更`;
      case "ko":
        return `바꾸기`;
      case "pt-BR":
        return `Alterar`;
      case "ru":
        return `Заменить`;
      case "vi":
        return `Đổi`;
      case "zh-Hans":
        return `更改`;
      case "zh-Hant":
        return `變更`;
      case "en-XA":
        return `[Çĥáñĝé ~~]`;
      case "ar-XB":
        return `‮Change‬`;
    }
    return `Change`;
  }
  function hatsActionChuck() {
    switch (currentLanguage()) {
      case "ar":
        return `حذف`;
      case "de":
        return `Löschen`;
      case "es":
        return `Quitar`;
      case "fr":
        return `Supprimer`;
      case "ja":
        return `削除`;
      case "ko":
        return `지우기`;
      case "pt-BR":
        return `Remover`;
      case "ru":
        return `Удалить`;
      case "vi":
        return `Xóa`;
      case "zh-Hans":
        return `删除`;
      case "zh-Hant":
        return `刪除`;
      case "en-XA":
        return `[Çĥûçķ ~~]`;
      case "ar-XB":
        return `‮Chuck‬`;
    }
    return `Chuck`;
  }
  function hatsActionCopy() {
    switch (currentLanguage()) {
      case "ar":
        return `نسخ`;
      case "de":
        return `Kopieren`;
      case "es":
        return `Copiar`;
      case "fr":
        return `Copier`;
      case "ja":
        return `コピー`;
      case "ko":
        return `복사`;
      case "pt-BR":
        return `Copiar`;
      case "ru":
        return `Копировать`;
      case "vi":
        return `Sao chép`;
      case "zh-Hans":
        return `复制`;
      case "zh-Hant":
        return `複製`;
      case "en-XA":
        return `[Çöþý ~~]`;
      case "ar-XB":
        return `‮Copy‬`;
    }
    return `Copy`;
  }
  function hatsActionFollow() {
    switch (currentLanguage()) {
      case "ar":
        return `متابعة`;
      case "de":
        return `Folgen`;
      case "es":
        return `Seguir`;
      case "fr":
        return `Suivre`;
      case "ja":
        return `たどる`;
      case "ko":
        return `따라가기`;
      case "pt-BR":
        return `Seguir`;
      case "ru":
        return `Перейти`;
      case "vi":
        return `Theo`;
      case "zh-Hans":
        return `跟随`;
      case "zh-Hant":
        return `跟隨`;
      case "en-XA":
        return `[Ƒöļļöŵ ~~]`;
      case "ar-XB":
        return `‮Follow‬`;
    }
    return `Follow`;
  }
  function hatsActionPoint() {
    switch (currentLanguage()) {
      case "ar":
        return `تأشير`;
      case "de":
        return `Zeigen`;
      case "es":
        return `Señalar`;
      case "fr":
        return `Pointer`;
      case "ja":
        return `指す`;
      case "ko":
        return `가리키기`;
      case "pt-BR":
        return `Apontar`;
      case "ru":
        return `Указать`;
      case "vi":
        return `Trỏ tới`;
      case "zh-Hans":
        return `指向`;
      case "zh-Hant":
        return `指向`;
      case "en-XA":
        return `[Þöîñţ ~~]`;
      case "ar-XB":
        return `‮Point‬`;
    }
    return `Point`;
  }
  function hatsActionTake() {
    switch (currentLanguage()) {
      case "ar":
        return `اختيار`;
      case "de":
        return `Nehmen`;
      case "es":
        return `Tomar`;
      case "fr":
        return `Prendre`;
      case "ja":
        return `選ぶ`;
      case "ko":
        return `선택`;
      case "pt-BR":
        return `Pegar`;
      case "ru":
        return `Взять`;
      case "vi":
        return `Lấy`;
      case "zh-Hans":
        return `选取`;
      case "zh-Hant":
        return `選取`;
      case "en-XA":
        return `[Ţáķé ~~]`;
      case "ar-XB":
        return `‮Take‬`;
    }
    return `Take`;
  }
  function hatsColorBlue() {
    switch (currentLanguage()) {
      case "ar":
        return `blue`;
      case "de":
        return `blue`;
      case "es":
        return `blue`;
      case "fr":
        return `blue`;
      case "ja":
        return `blue`;
      case "ko":
        return `blue`;
      case "pt-BR":
        return `blue`;
      case "ru":
        return `blue`;
      case "vi":
        return `blue`;
      case "zh-Hans":
        return `blue`;
      case "zh-Hant":
        return `blue`;
      case "en-XA":
        return `[ƀļûé ~~]`;
      case "ar-XB":
        return `‮blue‬`;
    }
    return `blue`;
  }
  function hatsColorGreen() {
    switch (currentLanguage()) {
      case "ar":
        return `green`;
      case "de":
        return `green`;
      case "es":
        return `green`;
      case "fr":
        return `green`;
      case "ja":
        return `green`;
      case "ko":
        return `green`;
      case "pt-BR":
        return `green`;
      case "ru":
        return `green`;
      case "vi":
        return `green`;
      case "zh-Hans":
        return `green`;
      case "zh-Hant":
        return `green`;
      case "en-XA":
        return `[ĝŕééñ ~~]`;
      case "ar-XB":
        return `‮green‬`;
    }
    return `green`;
  }
  function hatsColorPink() {
    switch (currentLanguage()) {
      case "ar":
        return `pink`;
      case "de":
        return `pink`;
      case "es":
        return `pink`;
      case "fr":
        return `pink`;
      case "ja":
        return `pink`;
      case "ko":
        return `pink`;
      case "pt-BR":
        return `pink`;
      case "ru":
        return `pink`;
      case "vi":
        return `pink`;
      case "zh-Hans":
        return `pink`;
      case "zh-Hant":
        return `pink`;
      case "en-XA":
        return `[þîñķ ~~]`;
      case "ar-XB":
        return `‮pink‬`;
    }
    return `pink`;
  }
  function hatsColorRed() {
    switch (currentLanguage()) {
      case "ar":
        return `red`;
      case "de":
        return `red`;
      case "es":
        return `red`;
      case "fr":
        return `red`;
      case "ja":
        return `red`;
      case "ko":
        return `red`;
      case "pt-BR":
        return `red`;
      case "ru":
        return `red`;
      case "vi":
        return `red`;
      case "zh-Hans":
        return `red`;
      case "zh-Hant":
        return `red`;
      case "en-XA":
        return `[ŕéð ~]`;
      case "ar-XB":
        return `‮red‬`;
    }
    return `red`;
  }
  function hatsColorUserColor1() {
    switch (currentLanguage()) {
      case "ar":
        return `لون مخصص 1`;
      case "de":
        return `Benutzerfarbe 1`;
      case "es":
        return `Color propio 1`;
      case "fr":
        return `Couleur perso 1`;
      case "ja":
        return `ユーザー色 1`;
      case "ko":
        return `사용자 색 1`;
      case "pt-BR":
        return `Cor própria 1`;
      case "ru":
        return `Свой цвет 1`;
      case "vi":
        return `Màu riêng 1`;
      case "zh-Hans":
        return `自定义颜色 1`;
      case "zh-Hant":
        return `自訂顏色 1`;
      case "en-XA":
        return `[Ûšéŕ çöļöŕ 1 ~~~~]`;
      case "ar-XB":
        return `‮User color 1‬`;
    }
    return `User color 1`;
  }
  function hatsColorUserColor2() {
    switch (currentLanguage()) {
      case "ar":
        return `لون مخصص 2`;
      case "de":
        return `Benutzerfarbe 2`;
      case "es":
        return `Color propio 2`;
      case "fr":
        return `Couleur perso 2`;
      case "ja":
        return `ユーザー色 2`;
      case "ko":
        return `사용자 색 2`;
      case "pt-BR":
        return `Cor própria 2`;
      case "ru":
        return `Свой цвет 2`;
      case "vi":
        return `Màu riêng 2`;
      case "zh-Hans":
        return `自定义颜色 2`;
      case "zh-Hant":
        return `自訂顏色 2`;
      case "en-XA":
        return `[Ûšéŕ çöļöŕ 2 ~~~~]`;
      case "ar-XB":
        return `‮User color 2‬`;
    }
    return `User color 2`;
  }
  function hatsColorUserColor3() {
    switch (currentLanguage()) {
      case "ar":
        return `لون مخصص 3`;
      case "de":
        return `Benutzerfarbe 3`;
      case "es":
        return `Color propio 3`;
      case "fr":
        return `Couleur perso 3`;
      case "ja":
        return `ユーザー色 3`;
      case "ko":
        return `사용자 색 3`;
      case "pt-BR":
        return `Cor própria 3`;
      case "ru":
        return `Свой цвет 3`;
      case "vi":
        return `Màu riêng 3`;
      case "zh-Hans":
        return `自定义颜色 3`;
      case "zh-Hant":
        return `自訂顏色 3`;
      case "en-XA":
        return `[Ûšéŕ çöļöŕ 3 ~~~~]`;
      case "ar-XB":
        return `‮User color 3‬`;
    }
    return `User color 3`;
  }
  function hatsColorUserColor4() {
    switch (currentLanguage()) {
      case "ar":
        return `لون مخصص 4`;
      case "de":
        return `Benutzerfarbe 4`;
      case "es":
        return `Color propio 4`;
      case "fr":
        return `Couleur perso 4`;
      case "ja":
        return `ユーザー色 4`;
      case "ko":
        return `사용자 색 4`;
      case "pt-BR":
        return `Cor própria 4`;
      case "ru":
        return `Свой цвет 4`;
      case "vi":
        return `Màu riêng 4`;
      case "zh-Hans":
        return `自定义颜色 4`;
      case "zh-Hant":
        return `自訂顏色 4`;
      case "en-XA":
        return `[Ûšéŕ çöļöŕ 4 ~~~~]`;
      case "ar-XB":
        return `‮User color 4‬`;
    }
    return `User color 4`;
  }
  function hatsColorYellow() {
    switch (currentLanguage()) {
      case "ar":
        return `yellow`;
      case "de":
        return `yellow`;
      case "es":
        return `yellow`;
      case "fr":
        return `yellow`;
      case "ja":
        return `yellow`;
      case "ko":
        return `yellow`;
      case "pt-BR":
        return `yellow`;
      case "ru":
        return `yellow`;
      case "vi":
        return `yellow`;
      case "zh-Hans":
        return `yellow`;
      case "zh-Hant":
        return `yellow`;
      case "en-XA":
        return `[ýéļļöŵ ~~]`;
      case "ar-XB":
        return `‮yellow‬`;
    }
    return `yellow`;
  }
  function hatsCopyFailed() {
    switch (currentLanguage()) {
      case "ar":
        return `تعذّر نسخ الكلمة`;
      case "de":
        return `Das Wort konnte nicht kopiert werden`;
      case "es":
        return `No se pudo copiar la palabra`;
      case "fr":
        return `Le mot n’a pas pu être copié`;
      case "ja":
        return `単語をコピーできませんでした`;
      case "ko":
        return `단어를 복사하지 못했습니다`;
      case "pt-BR":
        return `Não foi possível copiar a palavra`;
      case "ru":
        return `Не удалось скопировать слово`;
      case "vi":
        return `Không sao chép được từ này`;
      case "zh-Hans":
        return `无法复制这个词`;
      case "zh-Hant":
        return `無法複製這個詞`;
      case "en-XA":
        return `[Ţĥé ŵöŕð çöûļð ñöţ ƀé çöþîéð ~~~~~~~~~~]`;
      case "ar-XB":
        return `‮The word could not be copied‬`;
    }
    return `The word could not be copied`;
  }
  function hatsModeLine(input) {
    const action = input.action;
    switch (currentLanguage()) {
      case "ar":
        return `وضع القبعات: ${action}. اكتب الحرف الذي تحته قبعة. للقبعة الملونة أو ذات الشكل، اضغط ⇧ مع حرف لونها أو شكلها أولًا. يخرج Escape.`;
      case "de":
        return `Hutmodus: ${action}. Tippe das Zeichen unter einem Hut. Für einen farbigen oder geformten Hut halte zuerst ⇧ und tippe den Buchstaben seiner Farbe oder Form. Escape beendet.`;
      case "es":
        return `Modo sombrero: ${action}. Escribe el carácter bajo un sombrero. Para un sombrero de color o de forma, mantén ⇧ y escribe antes la letra de su color o forma. Escape sale.`;
      case "fr":
        return `Mode chapeau : ${action}. Tapez le caractère sous un chapeau. Pour un chapeau coloré ou à forme, maintenez ⇧ et tapez d’abord la lettre de sa couleur ou de sa forme. Échap quitte.`;
      case "ja":
        return `帽子モード: ${action}。帽子の下の文字を入力します。色付きや形付きの帽子は、先に ⇧ を押しながら色や形の文字を入力します。Escape で終了します。`;
      case "ko":
        return `모자 모드: ${action}. 모자 아래의 문자를 입력하세요. 색깔이나 모양이 있는 모자는 먼저 ⇧를 누른 채 색이나 모양의 글자를 입력하세요. Escape로 나갑니다.`;
      case "pt-BR":
        return `Modo chapéu: ${action}. Digite o caractere sob um chapéu. Para um chapéu colorido ou com forma, segure ⇧ e digite antes a letra da cor ou da forma. Escape sai.`;
      case "ru":
        return `Режим шляп: ${action}. Введите символ под шляпой. Для цветной шляпы или шляпы с формой удерживайте ⇧ и сначала введите букву её цвета или формы. Escape выходит.`;
      case "vi":
        return `Chế độ mũ: ${action}. Gõ ký tự dưới một chiếc mũ. Với mũ có màu hoặc hình dạng, giữ ⇧ và gõ trước chữ cái của màu hoặc hình dạng đó. Escape để thoát.`;
      case "zh-Hans":
        return `帽子模式：${action}。输入帽子下方的字符。带颜色或形状的帽子，先按住 ⇧ 输入其颜色或形状的字母。按 Escape 退出。`;
      case "zh-Hant":
        return `帽子模式：${action}。輸入帽子下方的字元。有顏色或形狀的帽子，先按住 ⇧ 輸入其顏色或形狀的字母。按 Escape 離開。`;
      case "en-XA":
        return `[Ĥáţ ɱöðé: ${action}. Ţýþé ţĥé çĥáŕáçţéŕ ûñðéŕ á ĥáţ. Ƒöŕ á çöļöŕéð öŕ šĥáþéð ĥáţ, ĥöļð ⇧ áñð ţýþé îţš çöļöŕ'š öŕ šĥáþé'š ļéţţéŕ ƒîŕšţ. Éšçáþé ļéáṽéš. ~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~]`;
      case "ar-XB":
        return `‮Hat mode: ‬${action}‮. Type the character under a hat. For a colored or shaped hat, hold ⇧ and type its color's or shape's letter first. Escape leaves.‬`;
    }
    return `Hat mode: ${action}. Type the character under a hat. For a colored or shaped hat, hold ⇧ and type its color's or shape's letter first. Escape leaves.`;
  }
  function hatsNoHat(input) {
    const keys2 = input.keys;
    switch (currentLanguage()) {
      case "ar":
        return `لا توجد قبعة اسمها ${keys2}`;
      case "de":
        return `Kein Hut heißt ${keys2}`;
      case "es":
        return `Ningún sombrero se llama ${keys2}`;
      case "fr":
        return `Aucun chapeau ne s’appelle ${keys2}`;
      case "ja":
        return `${keys2} という名前の帽子はありません`;
      case "ko":
        return `${keys2}라는 모자가 없습니다`;
      case "pt-BR":
        return `Nenhum chapéu se chama ${keys2}`;
      case "ru":
        return `Нет шляпы с именем ${keys2}`;
      case "vi":
        return `Không có mũ nào tên ${keys2}`;
      case "zh-Hans":
        return `没有名为 ${keys2} 的帽子`;
      case "zh-Hant":
        return `沒有名為 ${keys2} 的帽子`;
      case "en-XA":
        return `[Ñö ĥáţ îš ñáɱéð ${keys2} ~~~~~~]`;
      case "ar-XB":
        return `‮No hat is named ‬${keys2}`;
    }
    return `No hat is named ${keys2}`;
  }
  function hatsNoTextBox() {
    switch (currentLanguage()) {
      case "ar":
        return `لا يوجد مربع رسالة لإحضار الكلمة إليه`;
      case "de":
        return `Es gibt kein Nachrichtenfeld, in das das Wort kommen könnte`;
      case "es":
        return `No hay un cuadro de mensaje donde traer la palabra`;
      case "fr":
        return `Aucune zone de message n’est disponible pour y amener le mot`;
      case "ja":
        return `単語を持ってくるメッセージ欄がありません`;
      case "ko":
        return `단어를 가져올 메시지 입력란이 없습니다`;
      case "pt-BR":
        return `Não há caixa de mensagem para trazer a palavra`;
      case "ru":
        return `Нет поля сообщения, куда можно перенести слово`;
      case "vi":
        return `Không có ô tin nhắn để đưa từ vào`;
      case "zh-Hans":
        return `没有可放入该单词的消息框`;
      case "zh-Hant":
        return `沒有可放入該單字的訊息方塊`;
      case "en-XA":
        return `[Ţĥéŕé îš ñö ɱéššáĝé ƀöẋ ţö ƀŕîñĝ ţĥé ŵöŕð îñţö ~~~~~~~~~~~~~~~~]`;
      case "ar-XB":
        return `‮There is no message box to bring the word into‬`;
    }
    return `There is no message box to bring the word into`;
  }
  function hatsNotEditable() {
    switch (currentLanguage()) {
      case "ar":
        return `يعمل chuck وchange في مربعات الرسائل فقط`;
      case "de":
        return `Löschen und Ändern funktionieren nur in den Nachrichtenfeldern`;
      case "es":
        return `Chuck y change solo funcionan en los cuadros de mensaje`;
      case "fr":
        return `Chuck et change ne fonctionnent que dans les zones de message`;
      case "ja":
        return `chuck と change はメッセージ欄でのみ使えます`;
      case "ko":
        return `chuck과 change는 메시지 입력란에서만 작동합니다`;
      case "pt-BR":
        return `Chuck e change só funcionam nas caixas de mensagem`;
      case "ru":
        return `Chuck и change работают только в полях сообщений`;
      case "vi":
        return `Chuck và change chỉ dùng được trong các ô tin nhắn`;
      case "zh-Hans":
        return `chuck 和 change 只能在消息框中使用`;
      case "zh-Hant":
        return `chuck 和 change 只能在訊息方塊中使用`;
      case "en-XA":
        return `[Çĥûçķ áñð çĥáñĝé ŵöŕķ öñļý îñ ţĥé ɱéššáĝé ƀöẋéš ~~~~~~~~~~~~~~~~]`;
      case "ar-XB":
        return `‮Chuck and change work only in the message boxes‬`;
    }
    return `Chuck and change work only in the message boxes`;
  }
  function hatsNothingToFollow() {
    switch (currentLanguage()) {
      case "ar":
        return `هذه الكلمة ليست رابطًا ولا زرًا`;
      case "de":
        return `Dieses Wort ist kein Link und keine Schaltfläche`;
      case "es":
        return `Esa palabra no es un enlace ni un botón`;
      case "fr":
        return `Ce mot n’est ni un lien ni un bouton`;
      case "ja":
        return `その単語はリンクでもボタンでもありません`;
      case "ko":
        return `그 단어는 링크도 버튼도 아닙니다`;
      case "pt-BR":
        return `Essa palavra não é um link nem um botão`;
      case "ru":
        return `Это слово не ссылка и не кнопка`;
      case "vi":
        return `Từ đó không phải liên kết hay nút`;
      case "zh-Hans":
        return `该单词不是链接或按钮`;
      case "zh-Hant":
        return `該單字不是連結或按鈕`;
      case "en-XA":
        return `[Ţĥáţ ŵöŕð îš ñöţ á ļîñķ öŕ á ƀûţţöñ ~~~~~~~~~~~~]`;
      case "ar-XB":
        return `‮That word is not a link or a button‬`;
    }
    return `That word is not a link or a button`;
  }
  function hatsPhoneOnlyLit() {
    switch (currentLanguage()) {
      case "ar":
        return `لا يمكن تحديد هذا النص، لذا أُضيئت الكلمة بدلًا من ذلك`;
      case "de":
        return `Dieser Text lässt sich nicht auswählen, deshalb wird das Wort stattdessen hervorgehoben`;
      case "es":
        return `Este texto no se puede seleccionar, así que se resalta la palabra`;
      case "fr":
        return `Ce texte ne peut pas être sélectionné, le mot est donc mis en évidence`;
      case "ja":
        return `このテキストは選択できないため、代わりに単語を強調表示しました`;
      case "ko":
        return `이 텍스트는 선택할 수 없어 대신 단어를 강조했습니다`;
      case "pt-BR":
        return `Este texto não pode ser selecionado, então a palavra foi destacada`;
      case "ru":
        return `Этот текст нельзя выделить, поэтому слово подсвечено`;
      case "vi":
        return `Không thể chọn văn bản này, nên từ được làm nổi bật thay vào đó`;
      case "zh-Hans":
        return `无法选中这段文字，因此改为突出显示该词`;
      case "zh-Hant":
        return `無法選取這段文字，因此改為醒目顯示該詞`;
      case "en-XA":
        return `[Ţĥîš ţéẋţ çáññöţ ƀé šéļéçţéð, šö ţĥé ŵöŕð îš ļîţ îñšţéáð ~~~~~~~~~~~~~~~~~~~]`;
      case "ar-XB":
        return `‮This text cannot be selected, so the word is lit instead‬`;
    }
    return `This text cannot be selected, so the word is lit instead`;
  }
  function hatsShapeBolt() {
    switch (currentLanguage()) {
      case "ar":
        return `bolt`;
      case "de":
        return `bolt`;
      case "es":
        return `bolt`;
      case "fr":
        return `bolt`;
      case "ja":
        return `bolt`;
      case "ko":
        return `bolt`;
      case "pt-BR":
        return `bolt`;
      case "ru":
        return `bolt`;
      case "vi":
        return `bolt`;
      case "zh-Hans":
        return `bolt`;
      case "zh-Hant":
        return `bolt`;
      case "en-XA":
        return `[ƀöļţ ~~]`;
      case "ar-XB":
        return `‮bolt‬`;
    }
    return `bolt`;
  }
  function hatsShapeCrosshairs() {
    switch (currentLanguage()) {
      case "ar":
        return `crosshairs`;
      case "de":
        return `crosshairs`;
      case "es":
        return `crosshairs`;
      case "fr":
        return `crosshairs`;
      case "ja":
        return `crosshairs`;
      case "ko":
        return `crosshairs`;
      case "pt-BR":
        return `crosshairs`;
      case "ru":
        return `crosshairs`;
      case "vi":
        return `crosshairs`;
      case "zh-Hans":
        return `crosshairs`;
      case "zh-Hant":
        return `crosshairs`;
      case "en-XA":
        return `[çŕöššĥáîŕš ~~~~]`;
      case "ar-XB":
        return `‮crosshairs‬`;
    }
    return `crosshairs`;
  }
  function hatsShapeCurve() {
    switch (currentLanguage()) {
      case "ar":
        return `curve`;
      case "de":
        return `curve`;
      case "es":
        return `curve`;
      case "fr":
        return `curve`;
      case "ja":
        return `curve`;
      case "ko":
        return `curve`;
      case "pt-BR":
        return `curve`;
      case "ru":
        return `curve`;
      case "vi":
        return `curve`;
      case "zh-Hans":
        return `curve`;
      case "zh-Hant":
        return `curve`;
      case "en-XA":
        return `[çûŕṽé ~~]`;
      case "ar-XB":
        return `‮curve‬`;
    }
    return `curve`;
  }
  function hatsShapeEx() {
    switch (currentLanguage()) {
      case "ar":
        return `ex`;
      case "de":
        return `ex`;
      case "es":
        return `ex`;
      case "fr":
        return `ex`;
      case "ja":
        return `ex`;
      case "ko":
        return `ex`;
      case "pt-BR":
        return `ex`;
      case "ru":
        return `ex`;
      case "vi":
        return `ex`;
      case "zh-Hans":
        return `ex`;
      case "zh-Hant":
        return `ex`;
      case "en-XA":
        return `[éẋ ~]`;
      case "ar-XB":
        return `‮ex‬`;
    }
    return `ex`;
  }
  function hatsShapeEye() {
    switch (currentLanguage()) {
      case "ar":
        return `eye`;
      case "de":
        return `eye`;
      case "es":
        return `eye`;
      case "fr":
        return `eye`;
      case "ja":
        return `eye`;
      case "ko":
        return `eye`;
      case "pt-BR":
        return `eye`;
      case "ru":
        return `eye`;
      case "vi":
        return `eye`;
      case "zh-Hans":
        return `eye`;
      case "zh-Hant":
        return `eye`;
      case "en-XA":
        return `[éýé ~]`;
      case "ar-XB":
        return `‮eye‬`;
    }
    return `eye`;
  }
  function hatsShapeFox() {
    switch (currentLanguage()) {
      case "ar":
        return `fox`;
      case "de":
        return `fox`;
      case "es":
        return `fox`;
      case "fr":
        return `fox`;
      case "ja":
        return `fox`;
      case "ko":
        return `fox`;
      case "pt-BR":
        return `fox`;
      case "ru":
        return `fox`;
      case "vi":
        return `fox`;
      case "zh-Hans":
        return `fox`;
      case "zh-Hant":
        return `fox`;
      case "en-XA":
        return `[ƒöẋ ~]`;
      case "ar-XB":
        return `‮fox‬`;
    }
    return `fox`;
  }
  function hatsShapeFrame() {
    switch (currentLanguage()) {
      case "ar":
        return `frame`;
      case "de":
        return `frame`;
      case "es":
        return `frame`;
      case "fr":
        return `frame`;
      case "ja":
        return `frame`;
      case "ko":
        return `frame`;
      case "pt-BR":
        return `frame`;
      case "ru":
        return `frame`;
      case "vi":
        return `frame`;
      case "zh-Hans":
        return `frame`;
      case "zh-Hant":
        return `frame`;
      case "en-XA":
        return `[ƒŕáɱé ~~]`;
      case "ar-XB":
        return `‮frame‬`;
    }
    return `frame`;
  }
  function hatsShapeHole() {
    switch (currentLanguage()) {
      case "ar":
        return `hole`;
      case "de":
        return `hole`;
      case "es":
        return `hole`;
      case "fr":
        return `hole`;
      case "ja":
        return `hole`;
      case "ko":
        return `hole`;
      case "pt-BR":
        return `hole`;
      case "ru":
        return `hole`;
      case "vi":
        return `hole`;
      case "zh-Hans":
        return `hole`;
      case "zh-Hant":
        return `hole`;
      case "en-XA":
        return `[ĥöļé ~~]`;
      case "ar-XB":
        return `‮hole‬`;
    }
    return `hole`;
  }
  function hatsShapePlay() {
    switch (currentLanguage()) {
      case "ar":
        return `play`;
      case "de":
        return `play`;
      case "es":
        return `play`;
      case "fr":
        return `play`;
      case "ja":
        return `play`;
      case "ko":
        return `play`;
      case "pt-BR":
        return `play`;
      case "ru":
        return `play`;
      case "vi":
        return `play`;
      case "zh-Hans":
        return `play`;
      case "zh-Hant":
        return `play`;
      case "en-XA":
        return `[þļáý ~~]`;
      case "ar-XB":
        return `‮play‬`;
    }
    return `play`;
  }
  function hatsShapeWing() {
    switch (currentLanguage()) {
      case "ar":
        return `wing`;
      case "de":
        return `wing`;
      case "es":
        return `wing`;
      case "fr":
        return `wing`;
      case "ja":
        return `wing`;
      case "ko":
        return `wing`;
      case "pt-BR":
        return `wing`;
      case "ru":
        return `wing`;
      case "vi":
        return `wing`;
      case "zh-Hans":
        return `wing`;
      case "zh-Hant":
        return `wing`;
      case "en-XA":
        return `[ŵîñĝ ~~]`;
      case "ar-XB":
        return `‮wing‬`;
    }
    return `wing`;
  }
  function hatsWordMoved() {
    switch (currentLanguage()) {
      case "ar":
        return `تحركت الكلمة؛ ابدأ وضع القبعات من جديد`;
      case "de":
        return `Das Wort hat sich bewegt; starte den Hutmodus neu`;
      case "es":
        return `Esa palabra se movió; vuelve a iniciar el modo sombrero`;
      case "fr":
        return `Ce mot a bougé ; relancez le mode chapeau`;
      case "ja":
        return `単語が動きました。帽子モードをもう一度始めてください`;
      case "ko":
        return `단어가 움직였습니다. 모자 모드를 다시 시작하세요`;
      case "pt-BR":
        return `Essa palavra se moveu; inicie o modo chapéu de novo`;
      case "ru":
        return `Слово сдвинулось; запустите режим шляп заново`;
      case "vi":
        return `Từ đó đã di chuyển; hãy bắt đầu lại chế độ mũ`;
      case "zh-Hans":
        return `这个词已移动，请重新开始帽子模式`;
      case "zh-Hant":
        return `這個詞已移動，請重新開始帽子模式`;
      case "en-XA":
        return `[Ţĥáţ ŵöŕð ɱöṽéð; šţáŕţ ĥáţ ɱöðé áĝáîñ ~~~~~~~~~~~~~]`;
      case "ar-XB":
        return `‮That word moved; start hat mode again‬`;
    }
    return `That word moved; start hat mode again`;
  }
  function refuseCursorlessIsOff() {
    switch (currentLanguage()) {
      case "ar":
        return `Cursorless متوقف في الإعدادات، لوحة المفاتيح`;
      case "de":
        return `Cursorless ist in den Einstellungen unter Tastatur aus`;
      case "es":
        return `Cursorless está desactivado en Ajustes, Teclado`;
      case "fr":
        return `Cursorless est désactivé dans Réglages, Clavier`;
      case "ja":
        return `Cursorless は「設定」の「キーボード」でオフになっています`;
      case "ko":
        return `Cursorless가 설정의 키보드에서 꺼져 있습니다`;
      case "pt-BR":
        return `O Cursorless está desligado em Ajustes, Teclado`;
      case "ru":
        return `Cursorless выключен в разделе «Настройки», «Клавиатура»`;
      case "vi":
        return `Cursorless đang tắt trong Cài đặt, Bàn phím`;
      case "zh-Hans":
        return `Cursorless 在“设置”的“键盘”中已关闭`;
      case "zh-Hant":
        return `Cursorless 在「設定」的「鍵盤」中已關閉`;
      case "en-XA":
        return `[Çûŕšöŕļéšš îš öƒƒ îñ Šéţţîñĝš, Ķéýƀöáŕð ~~~~~~~~~~~~~]`;
      case "ar-XB":
        return `‮Cursorless is off in Settings, Keyboard‬`;
    }
    return `Cursorless is off in Settings, Keyboard`;
  }
  function refuseHatsAreHidden() {
    switch (currentLanguage()) {
      case "ar":
        return `القبعات مخفية`;
      case "de":
        return `Die Hüte sind verborgen`;
      case "es":
        return `Los sombreros están ocultos`;
      case "fr":
        return `Les chapeaux sont masqués`;
      case "ja":
        return `帽子は非表示です`;
      case "ko":
        return `모자가 숨겨져 있습니다`;
      case "pt-BR":
        return `Os chapéus estão ocultos`;
      case "ru":
        return `Шляпы скрыты`;
      case "vi":
        return `Các mũ đang bị ẩn`;
      case "zh-Hans":
        return `帽子已隐藏`;
      case "zh-Hant":
        return `帽子已隱藏`;
      case "en-XA":
        return `[Ĥáţš áŕé ĥîððéñ ~~~~~]`;
      case "ar-XB":
        return `‮Hats are hidden‬`;
    }
    return `Hats are hidden`;
  }
  const HAT_COLOR_WORDS = {
    blue: hatsColorBlue,
    green: hatsColorGreen,
    red: hatsColorRed,
    pink: hatsColorPink,
    yellow: hatsColorYellow,
    userColor1: hatsColorUserColor1,
    userColor2: hatsColorUserColor2,
    userColor3: hatsColorUserColor3,
    userColor4: hatsColorUserColor4
  };
  const HAT_SHAPE_WORDS = {
    bolt: hatsShapeBolt,
    curve: hatsShapeCurve,
    fox: hatsShapeFox,
    frame: hatsShapeFrame,
    play: hatsShapePlay,
    wing: hatsShapeWing,
    hole: hatsShapeHole,
    ex: hatsShapeEx,
    crosshairs: hatsShapeCrosshairs,
    eye: hatsShapeEye
  };
  const HAT_ACTION_WORDS = {
    take: hatsActionTake,
    copy: hatsActionCopy,
    bring: hatsActionBring,
    point: hatsActionPoint,
    follow: hatsActionFollow,
    chuck: hatsActionChuck,
    change: hatsActionChange
  };
  function hatLegend(settings2) {
    return [
      ...HAT_COLORS.filter((color) => settings2.colors[color]).map((color) => ({
        keys: HAT_COLOR_KEYS[color].toUpperCase(),
        word: HAT_COLOR_WORDS[color]()
      })),
      ...HAT_SHAPES.filter(
        (shape) => shape !== HAT_DEFAULT_SHAPE && settings2.shapes[shape]
      ).map((shape) => ({
        keys: HAT_SHAPE_KEYS[shape].toUpperCase(),
        word: HAT_SHAPE_WORDS[shape]()
      }))
    ];
  }
  var freeGlobal = typeof global == "object" && global && global.Object === Object && global;
  var freeSelf = typeof self == "object" && self && self.Object === Object && self;
  var root = freeGlobal || freeSelf || Function("return this")();
  var Symbol$1 = root.Symbol;
  var objectProto$b = Object.prototype;
  var hasOwnProperty$8 = objectProto$b.hasOwnProperty;
  var nativeObjectToString$1 = objectProto$b.toString;
  var symToStringTag$1 = Symbol$1 ? Symbol$1.toStringTag : void 0;
  function getRawTag(value) {
    var isOwn = hasOwnProperty$8.call(value, symToStringTag$1), tag = value[symToStringTag$1];
    try {
      value[symToStringTag$1] = void 0;
      var unmasked = true;
    } catch (e2) {
    }
    var result = nativeObjectToString$1.call(value);
    if (unmasked) {
      if (isOwn) {
        value[symToStringTag$1] = tag;
      } else {
        delete value[symToStringTag$1];
      }
    }
    return result;
  }
  var objectProto$a = Object.prototype;
  var nativeObjectToString = objectProto$a.toString;
  function objectToString(value) {
    return nativeObjectToString.call(value);
  }
  var nullTag = "[object Null]", undefinedTag = "[object Undefined]";
  var symToStringTag = Symbol$1 ? Symbol$1.toStringTag : void 0;
  function baseGetTag(value) {
    if (value == null) {
      return value === void 0 ? undefinedTag : nullTag;
    }
    return symToStringTag && symToStringTag in Object(value) ? getRawTag(value) : objectToString(value);
  }
  function isObjectLike(value) {
    return value != null && typeof value == "object";
  }
  var symbolTag$1 = "[object Symbol]";
  function isSymbol(value) {
    return typeof value == "symbol" || isObjectLike(value) && baseGetTag(value) == symbolTag$1;
  }
  function arrayMap(array2, iteratee) {
    var index = -1, length = array2 == null ? 0 : array2.length, result = Array(length);
    while (++index < length) {
      result[index] = iteratee(array2[index], index, array2);
    }
    return result;
  }
  var isArray = Array.isArray;
  var symbolProto$1 = Symbol$1 ? Symbol$1.prototype : void 0, symbolToString = symbolProto$1 ? symbolProto$1.toString : void 0;
  function baseToString(value) {
    if (typeof value == "string") {
      return value;
    }
    if (isArray(value)) {
      return arrayMap(value, baseToString) + "";
    }
    if (isSymbol(value)) {
      return symbolToString ? symbolToString.call(value) : "";
    }
    var result = value + "";
    return result == "0" && 1 / value == -Infinity ? "-0" : result;
  }
  var reWhitespace = /\s/;
  function trimmedEndIndex(string) {
    var index = string.length;
    while (index-- && reWhitespace.test(string.charAt(index))) {
    }
    return index;
  }
  var reTrimStart = /^\s+/;
  function baseTrim(string) {
    return string ? string.slice(0, trimmedEndIndex(string) + 1).replace(reTrimStart, "") : string;
  }
  function isObject(value) {
    var type = typeof value;
    return value != null && (type == "object" || type == "function");
  }
  var NAN = 0 / 0;
  var reIsBadHex = /^[-+]0x[0-9a-f]+$/i;
  var reIsBinary = /^0b[01]+$/i;
  var reIsOctal = /^0o[0-7]+$/i;
  var freeParseInt = parseInt;
  function toNumber(value) {
    if (typeof value == "number") {
      return value;
    }
    if (isSymbol(value)) {
      return NAN;
    }
    if (isObject(value)) {
      var other = typeof value.valueOf == "function" ? value.valueOf() : value;
      value = isObject(other) ? other + "" : other;
    }
    if (typeof value != "string") {
      return value === 0 ? value : +value;
    }
    value = baseTrim(value);
    var isBinary = reIsBinary.test(value);
    return isBinary || reIsOctal.test(value) ? freeParseInt(value.slice(2), isBinary ? 2 : 8) : reIsBadHex.test(value) ? NAN : +value;
  }
  var INFINITY$1 = 1 / 0, MAX_INTEGER = 17976931348623157e292;
  function toFinite(value) {
    if (!value) {
      return value === 0 ? value : 0;
    }
    value = toNumber(value);
    if (value === INFINITY$1 || value === -INFINITY$1) {
      var sign = value < 0 ? -1 : 1;
      return sign * MAX_INTEGER;
    }
    return value === value ? value : 0;
  }
  function identity(value) {
    return value;
  }
  var asyncTag = "[object AsyncFunction]", funcTag$1 = "[object Function]", genTag = "[object GeneratorFunction]", proxyTag = "[object Proxy]";
  function isFunction(value) {
    if (!isObject(value)) {
      return false;
    }
    var tag = baseGetTag(value);
    return tag == funcTag$1 || tag == genTag || tag == asyncTag || tag == proxyTag;
  }
  var coreJsData = root["__core-js_shared__"];
  var maskSrcKey = (function() {
    var uid = /[^.]+$/.exec(coreJsData && coreJsData.keys && coreJsData.keys.IE_PROTO || "");
    return uid ? "Symbol(src)_1." + uid : "";
  })();
  function isMasked(func) {
    return !!maskSrcKey && maskSrcKey in func;
  }
  var funcProto$1 = Function.prototype;
  var funcToString$1 = funcProto$1.toString;
  function toSource(func) {
    if (func != null) {
      try {
        return funcToString$1.call(func);
      } catch (e2) {
      }
      try {
        return func + "";
      } catch (e2) {
      }
    }
    return "";
  }
  var reRegExpChar$1 = /[\\^$.*+?()[\]{}|]/g;
  var reIsHostCtor = /^\[object .+?Constructor\]$/;
  var funcProto = Function.prototype, objectProto$9 = Object.prototype;
  var funcToString = funcProto.toString;
  var hasOwnProperty$7 = objectProto$9.hasOwnProperty;
  var reIsNative = RegExp(
    "^" + funcToString.call(hasOwnProperty$7).replace(reRegExpChar$1, "\\$&").replace(/hasOwnProperty|(function).*?(?=\\\()| for .+?(?=\\\])/g, "$1.*?") + "$"
  );
  function baseIsNative(value) {
    if (!isObject(value) || isMasked(value)) {
      return false;
    }
    var pattern = isFunction(value) ? reIsNative : reIsHostCtor;
    return pattern.test(toSource(value));
  }
  function getValue(object2, key) {
    return object2 == null ? void 0 : object2[key];
  }
  function getNative(object2, key) {
    var value = getValue(object2, key);
    return baseIsNative(value) ? value : void 0;
  }
  var WeakMap$1 = getNative(root, "WeakMap");
  function apply(func, thisArg, args) {
    switch (args.length) {
      case 0:
        return func.call(thisArg);
      case 1:
        return func.call(thisArg, args[0]);
      case 2:
        return func.call(thisArg, args[0], args[1]);
      case 3:
        return func.call(thisArg, args[0], args[1], args[2]);
    }
    return func.apply(thisArg, args);
  }
  function noop() {
  }
  function copyArray(source, array2) {
    var index = -1, length = source.length;
    array2 || (array2 = Array(length));
    while (++index < length) {
      array2[index] = source[index];
    }
    return array2;
  }
  var HOT_COUNT = 800, HOT_SPAN = 16;
  var nativeNow = Date.now;
  function shortOut(func) {
    var count = 0, lastCalled = 0;
    return function() {
      var stamp = nativeNow(), remaining = HOT_SPAN - (stamp - lastCalled);
      lastCalled = stamp;
      if (remaining > 0) {
        if (++count >= HOT_COUNT) {
          return arguments[0];
        }
      } else {
        count = 0;
      }
      return func.apply(void 0, arguments);
    };
  }
  function constant(value) {
    return function() {
      return value;
    };
  }
  var defineProperty = (function() {
    try {
      var func = getNative(Object, "defineProperty");
      func({}, "", {});
      return func;
    } catch (e2) {
    }
  })();
  var baseSetToString = !defineProperty ? identity : function(func, string) {
    return defineProperty(func, "toString", {
      "configurable": true,
      "enumerable": false,
      "value": constant(string),
      "writable": true
    });
  };
  var setToString = shortOut(baseSetToString);
  function baseFindIndex(array2, predicate, fromIndex, fromRight) {
    var length = array2.length, index = fromIndex + -1;
    while (++index < length) {
      if (predicate(array2[index], index, array2)) {
        return index;
      }
    }
    return -1;
  }
  function baseIsNaN(value) {
    return value !== value;
  }
  function strictIndexOf(array2, value, fromIndex) {
    var index = fromIndex - 1, length = array2.length;
    while (++index < length) {
      if (array2[index] === value) {
        return index;
      }
    }
    return -1;
  }
  function baseIndexOf(array2, value, fromIndex) {
    return value === value ? strictIndexOf(array2, value, fromIndex) : baseFindIndex(array2, baseIsNaN, fromIndex);
  }
  function arrayIncludes(array2, value) {
    var length = array2 == null ? 0 : array2.length;
    return !!length && baseIndexOf(array2, value, 0) > -1;
  }
  var MAX_SAFE_INTEGER$1 = 9007199254740991;
  var reIsUint = /^(?:0|[1-9]\d*)$/;
  function isIndex(value, length) {
    var type = typeof value;
    length = length == null ? MAX_SAFE_INTEGER$1 : length;
    return !!length && (type == "number" || type != "symbol" && reIsUint.test(value)) && (value > -1 && value % 1 == 0 && value < length);
  }
  function eq(value, other) {
    return value === other || value !== value && other !== other;
  }
  var nativeMax$1 = Math.max;
  function overRest(func, start, transform2) {
    start = nativeMax$1(start === void 0 ? func.length - 1 : start, 0);
    return function() {
      var args = arguments, index = -1, length = nativeMax$1(args.length - start, 0), array2 = Array(length);
      while (++index < length) {
        array2[index] = args[start + index];
      }
      index = -1;
      var otherArgs = Array(start + 1);
      while (++index < start) {
        otherArgs[index] = args[index];
      }
      otherArgs[start] = transform2(array2);
      return apply(func, this, otherArgs);
    };
  }
  function baseRest(func, start) {
    return setToString(overRest(func, start, identity), func + "");
  }
  var MAX_SAFE_INTEGER = 9007199254740991;
  function isLength(value) {
    return typeof value == "number" && value > -1 && value % 1 == 0 && value <= MAX_SAFE_INTEGER;
  }
  function isArrayLike(value) {
    return value != null && isLength(value.length) && !isFunction(value);
  }
  function isIterateeCall(value, index, object2) {
    if (!isObject(object2)) {
      return false;
    }
    var type = typeof index;
    if (type == "number" ? isArrayLike(object2) && isIndex(index, object2.length) : type == "string" && index in object2) {
      return eq(object2[index], value);
    }
    return false;
  }
  var objectProto$8 = Object.prototype;
  function isPrototype(value) {
    var Ctor = value && value.constructor, proto = typeof Ctor == "function" && Ctor.prototype || objectProto$8;
    return value === proto;
  }
  function baseTimes(n2, iteratee) {
    var index = -1, result = Array(n2);
    while (++index < n2) {
      result[index] = iteratee(index);
    }
    return result;
  }
  var argsTag$2 = "[object Arguments]";
  function baseIsArguments(value) {
    return isObjectLike(value) && baseGetTag(value) == argsTag$2;
  }
  var objectProto$7 = Object.prototype;
  var hasOwnProperty$6 = objectProto$7.hasOwnProperty;
  var propertyIsEnumerable$1 = objectProto$7.propertyIsEnumerable;
  var isArguments = baseIsArguments(/* @__PURE__ */ (function() {
    return arguments;
  })()) ? baseIsArguments : function(value) {
    return isObjectLike(value) && hasOwnProperty$6.call(value, "callee") && !propertyIsEnumerable$1.call(value, "callee");
  };
  function stubFalse() {
    return false;
  }
  var freeExports$1 = typeof exports == "object" && exports && !exports.nodeType && exports;
  var freeModule$1 = freeExports$1 && typeof module == "object" && module && !module.nodeType && module;
  var moduleExports$1 = freeModule$1 && freeModule$1.exports === freeExports$1;
  var Buffer = moduleExports$1 ? root.Buffer : void 0;
  var nativeIsBuffer = Buffer ? Buffer.isBuffer : void 0;
  var isBuffer = nativeIsBuffer || stubFalse;
  var argsTag$1 = "[object Arguments]", arrayTag$1 = "[object Array]", boolTag$1 = "[object Boolean]", dateTag$1 = "[object Date]", errorTag$1 = "[object Error]", funcTag = "[object Function]", mapTag$2 = "[object Map]", numberTag$1 = "[object Number]", objectTag$2 = "[object Object]", regexpTag$1 = "[object RegExp]", setTag$2 = "[object Set]", stringTag$1 = "[object String]", weakMapTag$1 = "[object WeakMap]";
  var arrayBufferTag$1 = "[object ArrayBuffer]", dataViewTag$2 = "[object DataView]", float32Tag = "[object Float32Array]", float64Tag = "[object Float64Array]", int8Tag = "[object Int8Array]", int16Tag = "[object Int16Array]", int32Tag = "[object Int32Array]", uint8Tag = "[object Uint8Array]", uint8ClampedTag = "[object Uint8ClampedArray]", uint16Tag = "[object Uint16Array]", uint32Tag = "[object Uint32Array]";
  var typedArrayTags = {};
  typedArrayTags[float32Tag] = typedArrayTags[float64Tag] = typedArrayTags[int8Tag] = typedArrayTags[int16Tag] = typedArrayTags[int32Tag] = typedArrayTags[uint8Tag] = typedArrayTags[uint8ClampedTag] = typedArrayTags[uint16Tag] = typedArrayTags[uint32Tag] = true;
  typedArrayTags[argsTag$1] = typedArrayTags[arrayTag$1] = typedArrayTags[arrayBufferTag$1] = typedArrayTags[boolTag$1] = typedArrayTags[dataViewTag$2] = typedArrayTags[dateTag$1] = typedArrayTags[errorTag$1] = typedArrayTags[funcTag] = typedArrayTags[mapTag$2] = typedArrayTags[numberTag$1] = typedArrayTags[objectTag$2] = typedArrayTags[regexpTag$1] = typedArrayTags[setTag$2] = typedArrayTags[stringTag$1] = typedArrayTags[weakMapTag$1] = false;
  function baseIsTypedArray(value) {
    return isObjectLike(value) && isLength(value.length) && !!typedArrayTags[baseGetTag(value)];
  }
  function baseUnary(func) {
    return function(value) {
      return func(value);
    };
  }
  var freeExports = typeof exports == "object" && exports && !exports.nodeType && exports;
  var freeModule = freeExports && typeof module == "object" && module && !module.nodeType && module;
  var moduleExports = freeModule && freeModule.exports === freeExports;
  var freeProcess = moduleExports && freeGlobal.process;
  var nodeUtil = (function() {
    try {
      var types = freeModule && freeModule.require && freeModule.require("util").types;
      if (types) {
        return types;
      }
      return freeProcess && freeProcess.binding && freeProcess.binding("util");
    } catch (e2) {
    }
  })();
  var nodeIsTypedArray = nodeUtil && nodeUtil.isTypedArray;
  var isTypedArray = nodeIsTypedArray ? baseUnary(nodeIsTypedArray) : baseIsTypedArray;
  var objectProto$6 = Object.prototype;
  var hasOwnProperty$5 = objectProto$6.hasOwnProperty;
  function arrayLikeKeys(value, inherited) {
    var isArr = isArray(value), isArg = !isArr && isArguments(value), isBuff = !isArr && !isArg && isBuffer(value), isType = !isArr && !isArg && !isBuff && isTypedArray(value), skipIndexes = isArr || isArg || isBuff || isType, result = skipIndexes ? baseTimes(value.length, String) : [], length = result.length;
    for (var key in value) {
      if (hasOwnProperty$5.call(value, key) && !(skipIndexes && // Safari 9 has enumerable `arguments.length` in strict mode.
      (key == "length" || // Node.js 0.10 has enumerable non-index properties on buffers.
      isBuff && (key == "offset" || key == "parent") || // PhantomJS 2 has enumerable non-index properties on typed arrays.
      isType && (key == "buffer" || key == "byteLength" || key == "byteOffset") || // Skip index properties.
      isIndex(key, length)))) {
        result.push(key);
      }
    }
    return result;
  }
  function overArg(func, transform2) {
    return function(arg) {
      return func(transform2(arg));
    };
  }
  var nativeKeys = overArg(Object.keys, Object);
  var objectProto$5 = Object.prototype;
  var hasOwnProperty$4 = objectProto$5.hasOwnProperty;
  function baseKeys(object2) {
    if (!isPrototype(object2)) {
      return nativeKeys(object2);
    }
    var result = [];
    for (var key in Object(object2)) {
      if (hasOwnProperty$4.call(object2, key) && key != "constructor") {
        result.push(key);
      }
    }
    return result;
  }
  function keys(object2) {
    return isArrayLike(object2) ? arrayLikeKeys(object2) : baseKeys(object2);
  }
  var reIsDeepProp = /\.|\[(?:[^[\]]*|(["'])(?:(?!\1)[^\\]|\\.)*?\1)\]/, reIsPlainProp = /^\w*$/;
  function isKey(value, object2) {
    if (isArray(value)) {
      return false;
    }
    var type = typeof value;
    if (type == "number" || type == "symbol" || type == "boolean" || value == null || isSymbol(value)) {
      return true;
    }
    return reIsPlainProp.test(value) || !reIsDeepProp.test(value) || object2 != null && value in Object(object2);
  }
  var nativeCreate = getNative(Object, "create");
  function hashClear() {
    this.__data__ = nativeCreate ? nativeCreate(null) : {};
    this.size = 0;
  }
  function hashDelete(key) {
    var result = this.has(key) && delete this.__data__[key];
    this.size -= result ? 1 : 0;
    return result;
  }
  var HASH_UNDEFINED$2 = "__lodash_hash_undefined__";
  var objectProto$4 = Object.prototype;
  var hasOwnProperty$3 = objectProto$4.hasOwnProperty;
  function hashGet(key) {
    var data = this.__data__;
    if (nativeCreate) {
      var result = data[key];
      return result === HASH_UNDEFINED$2 ? void 0 : result;
    }
    return hasOwnProperty$3.call(data, key) ? data[key] : void 0;
  }
  var objectProto$3 = Object.prototype;
  var hasOwnProperty$2 = objectProto$3.hasOwnProperty;
  function hashHas(key) {
    var data = this.__data__;
    return nativeCreate ? data[key] !== void 0 : hasOwnProperty$2.call(data, key);
  }
  var HASH_UNDEFINED$1 = "__lodash_hash_undefined__";
  function hashSet(key, value) {
    var data = this.__data__;
    this.size += this.has(key) ? 0 : 1;
    data[key] = nativeCreate && value === void 0 ? HASH_UNDEFINED$1 : value;
    return this;
  }
  function Hash(entries) {
    var index = -1, length = entries == null ? 0 : entries.length;
    this.clear();
    while (++index < length) {
      var entry = entries[index];
      this.set(entry[0], entry[1]);
    }
  }
  Hash.prototype.clear = hashClear;
  Hash.prototype["delete"] = hashDelete;
  Hash.prototype.get = hashGet;
  Hash.prototype.has = hashHas;
  Hash.prototype.set = hashSet;
  function listCacheClear() {
    this.__data__ = [];
    this.size = 0;
  }
  function assocIndexOf(array2, key) {
    var length = array2.length;
    while (length--) {
      if (eq(array2[length][0], key)) {
        return length;
      }
    }
    return -1;
  }
  var arrayProto$1 = Array.prototype;
  var splice$1 = arrayProto$1.splice;
  function listCacheDelete(key) {
    var data = this.__data__, index = assocIndexOf(data, key);
    if (index < 0) {
      return false;
    }
    var lastIndex = data.length - 1;
    if (index == lastIndex) {
      data.pop();
    } else {
      splice$1.call(data, index, 1);
    }
    --this.size;
    return true;
  }
  function listCacheGet(key) {
    var data = this.__data__, index = assocIndexOf(data, key);
    return index < 0 ? void 0 : data[index][1];
  }
  function listCacheHas(key) {
    return assocIndexOf(this.__data__, key) > -1;
  }
  function listCacheSet(key, value) {
    var data = this.__data__, index = assocIndexOf(data, key);
    if (index < 0) {
      ++this.size;
      data.push([key, value]);
    } else {
      data[index][1] = value;
    }
    return this;
  }
  function ListCache(entries) {
    var index = -1, length = entries == null ? 0 : entries.length;
    this.clear();
    while (++index < length) {
      var entry = entries[index];
      this.set(entry[0], entry[1]);
    }
  }
  ListCache.prototype.clear = listCacheClear;
  ListCache.prototype["delete"] = listCacheDelete;
  ListCache.prototype.get = listCacheGet;
  ListCache.prototype.has = listCacheHas;
  ListCache.prototype.set = listCacheSet;
  var Map$1 = getNative(root, "Map");
  function mapCacheClear() {
    this.size = 0;
    this.__data__ = {
      "hash": new Hash(),
      "map": new (Map$1 || ListCache)(),
      "string": new Hash()
    };
  }
  function isKeyable(value) {
    var type = typeof value;
    return type == "string" || type == "number" || type == "symbol" || type == "boolean" ? value !== "__proto__" : value === null;
  }
  function getMapData(map, key) {
    var data = map.__data__;
    return isKeyable(key) ? data[typeof key == "string" ? "string" : "hash"] : data.map;
  }
  function mapCacheDelete(key) {
    var result = getMapData(this, key)["delete"](key);
    this.size -= result ? 1 : 0;
    return result;
  }
  function mapCacheGet(key) {
    return getMapData(this, key).get(key);
  }
  function mapCacheHas(key) {
    return getMapData(this, key).has(key);
  }
  function mapCacheSet(key, value) {
    var data = getMapData(this, key), size = data.size;
    data.set(key, value);
    this.size += data.size == size ? 0 : 1;
    return this;
  }
  function MapCache(entries) {
    var index = -1, length = entries == null ? 0 : entries.length;
    this.clear();
    while (++index < length) {
      var entry = entries[index];
      this.set(entry[0], entry[1]);
    }
  }
  MapCache.prototype.clear = mapCacheClear;
  MapCache.prototype["delete"] = mapCacheDelete;
  MapCache.prototype.get = mapCacheGet;
  MapCache.prototype.has = mapCacheHas;
  MapCache.prototype.set = mapCacheSet;
  var FUNC_ERROR_TEXT = "Expected a function";
  function memoize(func, resolver) {
    if (typeof func != "function" || resolver != null && typeof resolver != "function") {
      throw new TypeError(FUNC_ERROR_TEXT);
    }
    var memoized = function() {
      var args = arguments, key = resolver ? resolver.apply(this, args) : args[0], cache = memoized.cache;
      if (cache.has(key)) {
        return cache.get(key);
      }
      var result = func.apply(this, args);
      memoized.cache = cache.set(key, result) || cache;
      return result;
    };
    memoized.cache = new (memoize.Cache || MapCache)();
    return memoized;
  }
  memoize.Cache = MapCache;
  var MAX_MEMOIZE_SIZE = 500;
  function memoizeCapped(func) {
    var result = memoize(func, function(key) {
      if (cache.size === MAX_MEMOIZE_SIZE) {
        cache.clear();
      }
      return key;
    });
    var cache = result.cache;
    return result;
  }
  var rePropName = /[^.[\]]+|\[(?:(-?\d+(?:\.\d+)?)|(["'])((?:(?!\2)[^\\]|\\.)*?)\2)\]|(?=(?:\.|\[\])(?:\.|\[\]|$))/g;
  var reEscapeChar = /\\(\\)?/g;
  var stringToPath = memoizeCapped(function(string) {
    var result = [];
    if (string.charCodeAt(0) === 46) {
      result.push("");
    }
    string.replace(rePropName, function(match, number2, quote, subString) {
      result.push(quote ? subString.replace(reEscapeChar, "$1") : number2 || match);
    });
    return result;
  });
  function toString(value) {
    return value == null ? "" : baseToString(value);
  }
  function castPath(value, object2) {
    if (isArray(value)) {
      return value;
    }
    return isKey(value, object2) ? [value] : stringToPath(toString(value));
  }
  function toKey(value) {
    if (typeof value == "string" || isSymbol(value)) {
      return value;
    }
    var result = value + "";
    return result == "0" && 1 / value == -Infinity ? "-0" : result;
  }
  function baseGet(object2, path) {
    path = castPath(path, object2);
    var index = 0, length = path.length;
    while (object2 != null && index < length) {
      object2 = object2[toKey(path[index++])];
    }
    return index && index == length ? object2 : void 0;
  }
  function get(object2, path, defaultValue) {
    var result = object2 == null ? void 0 : baseGet(object2, path);
    return result === void 0 ? defaultValue : result;
  }
  function arrayPush(array2, values) {
    var index = -1, length = values.length, offset2 = array2.length;
    while (++index < length) {
      array2[offset2 + index] = values[index];
    }
    return array2;
  }
  function basePropertyOf(object2) {
    return function(key) {
      return object2 == null ? void 0 : object2[key];
    };
  }
  var deburredLetters = {
    // Latin-1 Supplement block.
    "À": "A",
    "Á": "A",
    "Â": "A",
    "Ã": "A",
    "Ä": "A",
    "Å": "A",
    "à": "a",
    "á": "a",
    "â": "a",
    "ã": "a",
    "ä": "a",
    "å": "a",
    "Ç": "C",
    "ç": "c",
    "Ð": "D",
    "ð": "d",
    "È": "E",
    "É": "E",
    "Ê": "E",
    "Ë": "E",
    "è": "e",
    "é": "e",
    "ê": "e",
    "ë": "e",
    "Ì": "I",
    "Í": "I",
    "Î": "I",
    "Ï": "I",
    "ì": "i",
    "í": "i",
    "î": "i",
    "ï": "i",
    "Ñ": "N",
    "ñ": "n",
    "Ò": "O",
    "Ó": "O",
    "Ô": "O",
    "Õ": "O",
    "Ö": "O",
    "Ø": "O",
    "ò": "o",
    "ó": "o",
    "ô": "o",
    "õ": "o",
    "ö": "o",
    "ø": "o",
    "Ù": "U",
    "Ú": "U",
    "Û": "U",
    "Ü": "U",
    "ù": "u",
    "ú": "u",
    "û": "u",
    "ü": "u",
    "Ý": "Y",
    "ý": "y",
    "ÿ": "y",
    "Æ": "Ae",
    "æ": "ae",
    "Þ": "Th",
    "þ": "th",
    "ß": "ss",
    // Latin Extended-A block.
    "Ā": "A",
    "Ă": "A",
    "Ą": "A",
    "ā": "a",
    "ă": "a",
    "ą": "a",
    "Ć": "C",
    "Ĉ": "C",
    "Ċ": "C",
    "Č": "C",
    "ć": "c",
    "ĉ": "c",
    "ċ": "c",
    "č": "c",
    "Ď": "D",
    "Đ": "D",
    "ď": "d",
    "đ": "d",
    "Ē": "E",
    "Ĕ": "E",
    "Ė": "E",
    "Ę": "E",
    "Ě": "E",
    "ē": "e",
    "ĕ": "e",
    "ė": "e",
    "ę": "e",
    "ě": "e",
    "Ĝ": "G",
    "Ğ": "G",
    "Ġ": "G",
    "Ģ": "G",
    "ĝ": "g",
    "ğ": "g",
    "ġ": "g",
    "ģ": "g",
    "Ĥ": "H",
    "Ħ": "H",
    "ĥ": "h",
    "ħ": "h",
    "Ĩ": "I",
    "Ī": "I",
    "Ĭ": "I",
    "Į": "I",
    "İ": "I",
    "ĩ": "i",
    "ī": "i",
    "ĭ": "i",
    "į": "i",
    "ı": "i",
    "Ĵ": "J",
    "ĵ": "j",
    "Ķ": "K",
    "ķ": "k",
    "ĸ": "k",
    "Ĺ": "L",
    "Ļ": "L",
    "Ľ": "L",
    "Ŀ": "L",
    "Ł": "L",
    "ĺ": "l",
    "ļ": "l",
    "ľ": "l",
    "ŀ": "l",
    "ł": "l",
    "Ń": "N",
    "Ņ": "N",
    "Ň": "N",
    "Ŋ": "N",
    "ń": "n",
    "ņ": "n",
    "ň": "n",
    "ŋ": "n",
    "Ō": "O",
    "Ŏ": "O",
    "Ő": "O",
    "ō": "o",
    "ŏ": "o",
    "ő": "o",
    "Ŕ": "R",
    "Ŗ": "R",
    "Ř": "R",
    "ŕ": "r",
    "ŗ": "r",
    "ř": "r",
    "Ś": "S",
    "Ŝ": "S",
    "Ş": "S",
    "Š": "S",
    "ś": "s",
    "ŝ": "s",
    "ş": "s",
    "š": "s",
    "Ţ": "T",
    "Ť": "T",
    "Ŧ": "T",
    "ţ": "t",
    "ť": "t",
    "ŧ": "t",
    "Ũ": "U",
    "Ū": "U",
    "Ŭ": "U",
    "Ů": "U",
    "Ű": "U",
    "Ų": "U",
    "ũ": "u",
    "ū": "u",
    "ŭ": "u",
    "ů": "u",
    "ű": "u",
    "ų": "u",
    "Ŵ": "W",
    "ŵ": "w",
    "Ŷ": "Y",
    "ŷ": "y",
    "Ÿ": "Y",
    "Ź": "Z",
    "Ż": "Z",
    "Ž": "Z",
    "ź": "z",
    "ż": "z",
    "ž": "z",
    "Ĳ": "IJ",
    "ĳ": "ij",
    "Œ": "Oe",
    "œ": "oe",
    "ŉ": "'n",
    "ſ": "s"
  };
  var deburrLetter = basePropertyOf(deburredLetters);
  var reLatin = /[\xc0-\xd6\xd8-\xf6\xf8-\xff\u0100-\u017f]/g;
  var rsComboMarksRange = "\\u0300-\\u036f", reComboHalfMarksRange = "\\ufe20-\\ufe2f", rsComboSymbolsRange = "\\u20d0-\\u20ff", rsComboRange = rsComboMarksRange + reComboHalfMarksRange + rsComboSymbolsRange;
  var rsCombo = "[" + rsComboRange + "]";
  var reComboMark = RegExp(rsCombo, "g");
  function deburr(string) {
    string = toString(string);
    return string && string.replace(reLatin, deburrLetter).replace(reComboMark, "");
  }
  function stackClear() {
    this.__data__ = new ListCache();
    this.size = 0;
  }
  function stackDelete(key) {
    var data = this.__data__, result = data["delete"](key);
    this.size = data.size;
    return result;
  }
  function stackGet(key) {
    return this.__data__.get(key);
  }
  function stackHas(key) {
    return this.__data__.has(key);
  }
  var LARGE_ARRAY_SIZE$1 = 200;
  function stackSet(key, value) {
    var data = this.__data__;
    if (data instanceof ListCache) {
      var pairs = data.__data__;
      if (!Map$1 || pairs.length < LARGE_ARRAY_SIZE$1 - 1) {
        pairs.push([key, value]);
        this.size = ++data.size;
        return this;
      }
      data = this.__data__ = new MapCache(pairs);
    }
    data.set(key, value);
    this.size = data.size;
    return this;
  }
  function Stack(entries) {
    var data = this.__data__ = new ListCache(entries);
    this.size = data.size;
  }
  Stack.prototype.clear = stackClear;
  Stack.prototype["delete"] = stackDelete;
  Stack.prototype.get = stackGet;
  Stack.prototype.has = stackHas;
  Stack.prototype.set = stackSet;
  function arrayFilter(array2, predicate) {
    var index = -1, length = array2 == null ? 0 : array2.length, resIndex = 0, result = [];
    while (++index < length) {
      var value = array2[index];
      if (predicate(value, index, array2)) {
        result[resIndex++] = value;
      }
    }
    return result;
  }
  function stubArray() {
    return [];
  }
  var objectProto$2 = Object.prototype;
  var propertyIsEnumerable = objectProto$2.propertyIsEnumerable;
  var nativeGetSymbols = Object.getOwnPropertySymbols;
  var getSymbols = !nativeGetSymbols ? stubArray : function(object2) {
    if (object2 == null) {
      return [];
    }
    object2 = Object(object2);
    return arrayFilter(nativeGetSymbols(object2), function(symbol) {
      return propertyIsEnumerable.call(object2, symbol);
    });
  };
  function baseGetAllKeys(object2, keysFunc, symbolsFunc) {
    var result = keysFunc(object2);
    return isArray(object2) ? result : arrayPush(result, symbolsFunc(object2));
  }
  function getAllKeys(object2) {
    return baseGetAllKeys(object2, keys, getSymbols);
  }
  var DataView = getNative(root, "DataView");
  var Promise$1 = getNative(root, "Promise");
  var Set$1 = getNative(root, "Set");
  var mapTag$1 = "[object Map]", objectTag$1 = "[object Object]", promiseTag = "[object Promise]", setTag$1 = "[object Set]", weakMapTag = "[object WeakMap]";
  var dataViewTag$1 = "[object DataView]";
  var dataViewCtorString = toSource(DataView), mapCtorString = toSource(Map$1), promiseCtorString = toSource(Promise$1), setCtorString = toSource(Set$1), weakMapCtorString = toSource(WeakMap$1);
  var getTag = baseGetTag;
  if (DataView && getTag(new DataView(new ArrayBuffer(1))) != dataViewTag$1 || Map$1 && getTag(new Map$1()) != mapTag$1 || Promise$1 && getTag(Promise$1.resolve()) != promiseTag || Set$1 && getTag(new Set$1()) != setTag$1 || WeakMap$1 && getTag(new WeakMap$1()) != weakMapTag) {
    getTag = function(value) {
      var result = baseGetTag(value), Ctor = result == objectTag$1 ? value.constructor : void 0, ctorString = Ctor ? toSource(Ctor) : "";
      if (ctorString) {
        switch (ctorString) {
          case dataViewCtorString:
            return dataViewTag$1;
          case mapCtorString:
            return mapTag$1;
          case promiseCtorString:
            return promiseTag;
          case setCtorString:
            return setTag$1;
          case weakMapCtorString:
            return weakMapTag;
        }
      }
      return result;
    };
  }
  var Uint8Array = root.Uint8Array;
  var HASH_UNDEFINED = "__lodash_hash_undefined__";
  function setCacheAdd(value) {
    this.__data__.set(value, HASH_UNDEFINED);
    return this;
  }
  function setCacheHas(value) {
    return this.__data__.has(value);
  }
  function SetCache(values) {
    var index = -1, length = values == null ? 0 : values.length;
    this.__data__ = new MapCache();
    while (++index < length) {
      this.add(values[index]);
    }
  }
  SetCache.prototype.add = SetCache.prototype.push = setCacheAdd;
  SetCache.prototype.has = setCacheHas;
  function arraySome(array2, predicate) {
    var index = -1, length = array2 == null ? 0 : array2.length;
    while (++index < length) {
      if (predicate(array2[index], index, array2)) {
        return true;
      }
    }
    return false;
  }
  function cacheHas(cache, key) {
    return cache.has(key);
  }
  var COMPARE_PARTIAL_FLAG$3 = 1, COMPARE_UNORDERED_FLAG$1 = 2;
  function equalArrays(array2, other, bitmask, customizer, equalFunc, stack) {
    var isPartial = bitmask & COMPARE_PARTIAL_FLAG$3, arrLength = array2.length, othLength = other.length;
    if (arrLength != othLength && !(isPartial && othLength > arrLength)) {
      return false;
    }
    var arrStacked = stack.get(array2);
    var othStacked = stack.get(other);
    if (arrStacked && othStacked) {
      return arrStacked == other && othStacked == array2;
    }
    var index = -1, result = true, seen = bitmask & COMPARE_UNORDERED_FLAG$1 ? new SetCache() : void 0;
    stack.set(array2, other);
    stack.set(other, array2);
    while (++index < arrLength) {
      var arrValue = array2[index], othValue = other[index];
      if (customizer) {
        var compared = isPartial ? customizer(othValue, arrValue, index, other, array2, stack) : customizer(arrValue, othValue, index, array2, other, stack);
      }
      if (compared !== void 0) {
        if (compared) {
          continue;
        }
        result = false;
        break;
      }
      if (seen) {
        if (!arraySome(other, function(othValue2, othIndex) {
          if (!cacheHas(seen, othIndex) && (arrValue === othValue2 || equalFunc(arrValue, othValue2, bitmask, customizer, stack))) {
            return seen.push(othIndex);
          }
        })) {
          result = false;
          break;
        }
      } else if (!(arrValue === othValue || equalFunc(arrValue, othValue, bitmask, customizer, stack))) {
        result = false;
        break;
      }
    }
    stack["delete"](array2);
    stack["delete"](other);
    return result;
  }
  function mapToArray(map) {
    var index = -1, result = Array(map.size);
    map.forEach(function(value, key) {
      result[++index] = [key, value];
    });
    return result;
  }
  function setToArray(set) {
    var index = -1, result = Array(set.size);
    set.forEach(function(value) {
      result[++index] = value;
    });
    return result;
  }
  var COMPARE_PARTIAL_FLAG$2 = 1, COMPARE_UNORDERED_FLAG = 2;
  var boolTag = "[object Boolean]", dateTag = "[object Date]", errorTag = "[object Error]", mapTag = "[object Map]", numberTag = "[object Number]", regexpTag = "[object RegExp]", setTag = "[object Set]", stringTag = "[object String]", symbolTag = "[object Symbol]";
  var arrayBufferTag = "[object ArrayBuffer]", dataViewTag = "[object DataView]";
  var symbolProto = Symbol$1 ? Symbol$1.prototype : void 0, symbolValueOf = symbolProto ? symbolProto.valueOf : void 0;
  function equalByTag(object2, other, tag, bitmask, customizer, equalFunc, stack) {
    switch (tag) {
      case dataViewTag:
        if (object2.byteLength != other.byteLength || object2.byteOffset != other.byteOffset) {
          return false;
        }
        object2 = object2.buffer;
        other = other.buffer;
      case arrayBufferTag:
        if (object2.byteLength != other.byteLength || !equalFunc(new Uint8Array(object2), new Uint8Array(other))) {
          return false;
        }
        return true;
      case boolTag:
      case dateTag:
      case numberTag:
        return eq(+object2, +other);
      case errorTag:
        return object2.name == other.name && object2.message == other.message;
      case regexpTag:
      case stringTag:
        return object2 == other + "";
      case mapTag:
        var convert = mapToArray;
      case setTag:
        var isPartial = bitmask & COMPARE_PARTIAL_FLAG$2;
        convert || (convert = setToArray);
        if (object2.size != other.size && !isPartial) {
          return false;
        }
        var stacked = stack.get(object2);
        if (stacked) {
          return stacked == other;
        }
        bitmask |= COMPARE_UNORDERED_FLAG;
        stack.set(object2, other);
        var result = equalArrays(convert(object2), convert(other), bitmask, customizer, equalFunc, stack);
        stack["delete"](object2);
        return result;
      case symbolTag:
        if (symbolValueOf) {
          return symbolValueOf.call(object2) == symbolValueOf.call(other);
        }
    }
    return false;
  }
  var COMPARE_PARTIAL_FLAG$1 = 1;
  var objectProto$1 = Object.prototype;
  var hasOwnProperty$1 = objectProto$1.hasOwnProperty;
  function equalObjects(object2, other, bitmask, customizer, equalFunc, stack) {
    var isPartial = bitmask & COMPARE_PARTIAL_FLAG$1, objProps = getAllKeys(object2), objLength = objProps.length, othProps = getAllKeys(other), othLength = othProps.length;
    if (objLength != othLength && !isPartial) {
      return false;
    }
    var index = objLength;
    while (index--) {
      var key = objProps[index];
      if (!(isPartial ? key in other : hasOwnProperty$1.call(other, key))) {
        return false;
      }
    }
    var objStacked = stack.get(object2);
    var othStacked = stack.get(other);
    if (objStacked && othStacked) {
      return objStacked == other && othStacked == object2;
    }
    var result = true;
    stack.set(object2, other);
    stack.set(other, object2);
    var skipCtor = isPartial;
    while (++index < objLength) {
      key = objProps[index];
      var objValue = object2[key], othValue = other[key];
      if (customizer) {
        var compared = isPartial ? customizer(othValue, objValue, key, other, object2, stack) : customizer(objValue, othValue, key, object2, other, stack);
      }
      if (!(compared === void 0 ? objValue === othValue || equalFunc(objValue, othValue, bitmask, customizer, stack) : compared)) {
        result = false;
        break;
      }
      skipCtor || (skipCtor = key == "constructor");
    }
    if (result && !skipCtor) {
      var objCtor = object2.constructor, othCtor = other.constructor;
      if (objCtor != othCtor && ("constructor" in object2 && "constructor" in other) && !(typeof objCtor == "function" && objCtor instanceof objCtor && typeof othCtor == "function" && othCtor instanceof othCtor)) {
        result = false;
      }
    }
    stack["delete"](object2);
    stack["delete"](other);
    return result;
  }
  var COMPARE_PARTIAL_FLAG = 1;
  var argsTag = "[object Arguments]", arrayTag = "[object Array]", objectTag = "[object Object]";
  var objectProto = Object.prototype;
  var hasOwnProperty = objectProto.hasOwnProperty;
  function baseIsEqualDeep(object2, other, bitmask, customizer, equalFunc, stack) {
    var objIsArr = isArray(object2), othIsArr = isArray(other), objTag = objIsArr ? arrayTag : getTag(object2), othTag = othIsArr ? arrayTag : getTag(other);
    objTag = objTag == argsTag ? objectTag : objTag;
    othTag = othTag == argsTag ? objectTag : othTag;
    var objIsObj = objTag == objectTag, othIsObj = othTag == objectTag, isSameTag = objTag == othTag;
    if (isSameTag && isBuffer(object2)) {
      if (!isBuffer(other)) {
        return false;
      }
      objIsArr = true;
      objIsObj = false;
    }
    if (isSameTag && !objIsObj) {
      stack || (stack = new Stack());
      return objIsArr || isTypedArray(object2) ? equalArrays(object2, other, bitmask, customizer, equalFunc, stack) : equalByTag(object2, other, objTag, bitmask, customizer, equalFunc, stack);
    }
    if (!(bitmask & COMPARE_PARTIAL_FLAG)) {
      var objIsWrapped = objIsObj && hasOwnProperty.call(object2, "__wrapped__"), othIsWrapped = othIsObj && hasOwnProperty.call(other, "__wrapped__");
      if (objIsWrapped || othIsWrapped) {
        var objUnwrapped = objIsWrapped ? object2.value() : object2, othUnwrapped = othIsWrapped ? other.value() : other;
        stack || (stack = new Stack());
        return equalFunc(objUnwrapped, othUnwrapped, bitmask, customizer, stack);
      }
    }
    if (!isSameTag) {
      return false;
    }
    stack || (stack = new Stack());
    return equalObjects(object2, other, bitmask, customizer, equalFunc, stack);
  }
  function baseIsEqual(value, other, bitmask, customizer, stack) {
    if (value === other) {
      return true;
    }
    if (value == null || other == null || !isObjectLike(value) && !isObjectLike(other)) {
      return value !== value && other !== other;
    }
    return baseIsEqualDeep(value, other, bitmask, customizer, baseIsEqual, stack);
  }
  var reRegExpChar = /[\\^$.*+?()[\]{}|]/g, reHasRegExpChar = RegExp(reRegExpChar.source);
  function escapeRegExp(string) {
    string = toString(string);
    return string && reHasRegExpChar.test(string) ? string.replace(reRegExpChar, "\\$&") : string;
  }
  function isEqual(value, other) {
    return baseIsEqual(value, other);
  }
  function baseLt(value, other) {
    return value < other;
  }
  function baseExtremum(array2, iteratee, comparator) {
    var index = -1, length = array2.length;
    while (++index < length) {
      var value = array2[index], current = iteratee(value);
      if (current != null && (computed === void 0 ? current === current && !isSymbol(current) : comparator(current, computed))) {
        var computed = current, result = value;
      }
    }
    return result;
  }
  function min(array2) {
    return array2 && array2.length ? baseExtremum(array2, identity, baseLt) : void 0;
  }
  var arrayProto = Array.prototype;
  var splice = arrayProto.splice;
  function basePullAll(array2, values, iteratee, comparator) {
    var indexOf = baseIndexOf, index = -1, length = values.length, seen = array2;
    if (array2 === values) {
      values = copyArray(values);
    }
    while (++index < length) {
      var fromIndex = 0, value = values[index], computed = value;
      while ((fromIndex = indexOf(seen, computed, fromIndex)) > -1) {
        if (seen !== array2) {
          splice.call(seen, fromIndex, 1);
        }
        splice.call(array2, fromIndex, 1);
      }
    }
    return array2;
  }
  function pullAll(array2, values) {
    return array2 && array2.length && values && values.length ? basePullAll(array2, values) : array2;
  }
  var pull = baseRest(pullAll);
  var nativeCeil = Math.ceil, nativeMax = Math.max;
  function baseRange(start, end, step2, fromRight) {
    var index = -1, length = nativeMax(nativeCeil((end - start) / (step2 || 1)), 0), result = Array(length);
    while (length--) {
      result[++index] = start;
      start += step2;
    }
    return result;
  }
  function createRange(fromRight) {
    return function(start, end, step2) {
      if (step2 && typeof step2 != "number" && isIterateeCall(start, end, step2)) {
        end = step2 = void 0;
      }
      start = toFinite(start);
      if (end === void 0) {
        end = start;
        start = 0;
      } else {
        end = toFinite(end);
      }
      step2 = step2 === void 0 ? start < end ? 1 : -1 : toFinite(step2);
      return baseRange(start, end, step2);
    };
  }
  var range = createRange();
  var INFINITY = 1 / 0;
  var createSet = !(Set$1 && 1 / setToArray(new Set$1([, -0]))[1] == INFINITY) ? noop : function(values) {
    return new Set$1(values);
  };
  var LARGE_ARRAY_SIZE = 200;
  function baseUniq(array2, iteratee, comparator) {
    var index = -1, includes = arrayIncludes, length = array2.length, isCommon = true, result = [], seen = result;
    if (length >= LARGE_ARRAY_SIZE) {
      var set = createSet(array2);
      if (set) {
        return setToArray(set);
      }
      isCommon = false;
      includes = cacheHas;
      seen = new SetCache();
    } else {
      seen = result;
    }
    outer:
      while (++index < length) {
        var value = array2[index], computed = value;
        value = value !== 0 ? value : 0;
        if (isCommon && computed === computed) {
          var seenIndex = seen.length;
          while (seenIndex--) {
            if (seen[seenIndex] === computed) {
              continue outer;
            }
          }
          result.push(value);
        } else if (!includes(seen, computed, comparator)) {
          if (seen !== result) {
            seen.push(computed);
          }
          result.push(value);
        }
      }
    return result;
  }
  function uniq(array2) {
    return array2 && array2.length ? baseUniq(array2) : [];
  }
  class FakeCapabilities {
    commands = {
      clipboardPaste: void 0,
      clipboardCopy: void 0,
      toggleLineComment: void 0,
      indentLine: void 0,
      outdentLine: void 0,
      rename: void 0,
      quickFix: void 0,
      revealDefinition: void 0,
      revealTypeDefinition: void 0,
      showHover: void 0,
      showDebugHover: void 0,
      extractVariable: void 0,
      fold: void 0,
      highlight: { acceptsLocation: true },
      unfold: void 0,
      showReferences: void 0,
      insertLineAfter: void 0,
      gitAccept: void 0,
      gitRevert: void 0,
      gitStage: void 0,
      gitUnstage: void 0
    };
  }
  class FakeClipboard {
    clipboardContents = "";
    readText() {
      return Promise.resolve(this.clipboardContents);
    }
    writeText(value) {
      this.clipboardContents = value;
      return Promise.resolve();
    }
  }
  class Notifier {
    listeners = [];
    constructor() {
      this.registerListener = this.registerListener.bind(this);
    }
    /**
     * Notify all listeners that something has changed
     */
    notifyListeners = (...args) => {
      for (const listener of this.listeners.slice()) {
        listener(...args);
      }
    };
    /**
     * Register to be notified when {@link notifyListeners} is called
     * @param listener A function to be called when {@link notifyListeners} is called
     * @returns A function that can be called to unsubscribe from notifications
     */
    registerListener(listener) {
      this.listeners.push(listener);
      return {
        dispose: () => {
          pull(this.listeners, listener);
        }
      };
    }
  }
  var HatStability = /* @__PURE__ */ ((HatStability2) => {
    HatStability2["greedy"] = "greedy";
    HatStability2["balanced"] = "balanced";
    HatStability2["stable"] = "stable";
    return HatStability2;
  })(HatStability || {});
  const CONFIGURATION_DEFAULTS = {
    wordSeparators: ["_"],
    decorationDebounceDelayMs: 50,
    experimental: {
      hatStability: HatStability.balanced,
      keyboardTargetFollowsSelection: false
    },
    commandHistory: false,
    debug: false
  };
  class FakeConfiguration {
    notifier = new Notifier();
    mocks = {
      ...CONFIGURATION_DEFAULTS
    };
    scopes = [];
    constructor() {
      this.onDidChangeConfiguration = this.onDidChangeConfiguration.bind(this);
    }
    getOwnConfiguration(path, scope) {
      if (scope != null) {
        for (const { scope: candidateScope, values } of this.scopes) {
          if (scopeMatches(candidateScope, scope)) {
            return get(values, path) ?? get(this.mocks, path);
          }
        }
      }
      return get(this.mocks, path);
    }
    onDidChangeConfiguration = this.notifier.registerListener;
    mockConfiguration(key, value) {
      this.mocks[key] = value;
      this.notifier.notifyListeners();
    }
    mockConfigurationScope(scope, values, noNotification = false) {
      this.scopes.push({ scope, values });
      if (!noNotification) {
        this.notifier.notifyListeners();
      }
    }
  }
  function scopeMatches(candidateScope, scope) {
    return candidateScope.languageId === scope.languageId;
  }
  const KEY_VALUE_STORE_DEFAULTS = {
    hideInferenceWarning: false,
    tutorialProgress: {}
  };
  class FakeKeyValueStore {
    data = { ...KEY_VALUE_STORE_DEFAULTS };
    get(key) {
      return this.data[key];
    }
    set(key, value) {
      this.data[key] = value;
      return Promise.resolve();
    }
  }
  class FakeMessages {
    showMessage(_type, _id, _message, ..._options) {
      return Promise.resolve(void 0);
    }
  }
  class FakeIDE {
    configuration = new FakeConfiguration();
    keyValueStore = new FakeKeyValueStore();
    clipboard = new FakeClipboard();
    capabilities = new FakeCapabilities();
    messages;
    runMode = "test";
    cursorlessVersion = "0.0.0";
    workspaceFolders = void 0;
    disposables = [];
    assetsRoot_;
    quickPickReturnValue = void 0;
    constructor(messages = new FakeMessages()) {
      this.messages = messages;
    }
    async flashRanges(_flashDescriptors) {
    }
    async setHighlightRanges(_highlightId, _editor, _ranges) {
    }
    onDidOpenTextDocument = dummyEvent;
    onDidCloseTextDocument = dummyEvent;
    onDidChangeActiveTextEditor = dummyEvent;
    onDidChangeVisibleTextEditors = dummyEvent;
    onDidChangeTextEditorSelection = dummyEvent;
    onDidChangeTextEditorVisibleRanges = dummyEvent;
    onDidChangeTextDocument = dummyEvent;
    emitDidChangeTextDocument = dummyEmit;
    emitDidChangeTextEditorSelection = dummyEmit;
    mockAssetsRoot(_assetsRoot) {
      this.assetsRoot_ = _assetsRoot;
    }
    get assetsRoot() {
      if (this.assetsRoot_ == null) {
        throw new Error("Field `assetsRoot` has not yet been mocked");
      }
      return this.assetsRoot_;
    }
    get activeTextEditor() {
      throw new Error("activeTextEditor: not implemented");
    }
    get activeEditableTextEditor() {
      throw new Error("activeEditableTextEditor: not implemented");
    }
    get visibleTextEditors() {
      return [];
    }
    get visibleNotebookEditors() {
      return [];
    }
    getEditableTextEditor(_editor) {
      throw new Error("getEditableTextEditor: not implemented");
    }
    findInDocument(_query, _editor) {
      throw new Error("findInDocument: not implemented");
    }
    findInWorkspace(_query) {
      throw new Error("findInWorkspace: not implemented");
    }
    openTextDocument(_path) {
      throw new Error("openTextDocument: not implemented");
    }
    openUntitledTextDocument(_options) {
      throw new Error("openUntitledTextDocument: not implemented");
    }
    setQuickPickReturnValue(value) {
      this.quickPickReturnValue = value;
    }
    showQuickPick(_items, _options) {
      return Promise.resolve(this.quickPickReturnValue);
    }
    showInputBox(_options) {
      throw new Error("showInputBox: not implemented");
    }
    executeCommand(_command, ..._args) {
      throw new Error("executeCommand: not implemented");
    }
    disposeOnExit(...disposables) {
      this.disposables.push(...disposables);
      return () => pull(this.disposables, ...disposables);
    }
    exit() {
      for (const disposable of this.disposables) {
        disposable.dispose();
      }
    }
  }
  function dummyEvent() {
    return {
      dispose() {
      }
    };
  }
  function dummyEmit() {
  }
  function stringToInteger(input) {
    const trimmedValue = input.trim();
    if (trimmedValue.length === 0) {
      return void 0;
    }
    const value = Number(trimmedValue);
    if (Number.isInteger(value)) {
      return value;
    }
    return void 0;
  }
  class Position {
    /**
     * The zero-based line value.
     */
    line;
    /**
     * The zero-based character value.
     */
    character;
    /**
     * Create a position from a concise string representation.
     * The string should be in the format `line:character`, where both line and character
     * are zero-based.
     *
     * @param concise A concise string representation of a position.
     * @return A position with the given line and character values.
     */
    static fromConcise(concise) {
      const parts = concise.split(":");
      if (parts.length !== 2) {
        throw new Error(
          `Invalid concise position format: "${concise}". Expected "line:character" format.`
        );
      }
      const line = stringToInteger(parts[0]);
      const character = stringToInteger(parts[1]);
      if (line == null || character == null || line < 0 || character < 0) {
        throw new Error(
          `Invalid concise position format: "${concise}". Line and character should be non-negative integers.`
        );
      }
      return new Position(line, character);
    }
    /**
     * @param line A zero-based line value.
     * @param character A zero-based character value.
     */
    constructor(line, character) {
      this.line = line;
      this.character = character;
    }
    /**
     * Check if this position is equal to `other`.
     *
     * @param other A position.
     * @return `true` if the line and character of the given position are equal to
     * the line and character of this position.
     */
    isEqual(other) {
      return this.line === other.line && this.character === other.character;
    }
    /**
     * Check if this position is before `other`.
     *
     * @param other A position.
     * @return `true` if position is on a smaller line
     * or on the same line on a smaller character.
     */
    isBefore(other) {
      if (this.line < other.line) {
        return true;
      }
      if (this.line > other.line) {
        return false;
      }
      return this.character < other.character;
    }
    /**
     * Check if this position is after `other`.
     *
     * @param other A position.
     * @return `true` if position is on a greater line
     * or on the same line on a greater character.
     */
    isAfter(other) {
      if (this.line > other.line) {
        return true;
      }
      if (this.line < other.line) {
        return false;
      }
      return this.character > other.character;
    }
    /**
     * Check if this position is before or equal to `other`.
     *
     * @param other A position.
     * @return `true` if position is on a smaller line
     * or on the same line on a smaller or equal character.
     */
    isBeforeOrEqual(other) {
      return this.isEqual(other) || this.isBefore(other);
    }
    /**
     * Check if this position is after or equal to `other`.
     *
     * @param other A position.
     * @return `true` if position is on a greater line
     * or on the same line on a greater or equal character.
     */
    isAfterOrEqual(other) {
      return this.isEqual(other) || this.isAfter(other);
    }
    /**
     * Compare this to `other`.
     *
     * @param other A position.
     * @return A number smaller than zero if this position is before the given position,
     * a number greater than zero if this position is after the given position, or zero when
     * this and the given position are equal.
     */
    compareTo(other) {
      if (this.isBefore(other)) {
        return -1;
      }
      if (this.isAfter(other)) {
        return 1;
      }
      return 0;
    }
    /**
     * Create a new position derived from this position.
     *
     * @param line Value that should be used as line value, default is the {@link Position.line existing value}
     * @param character Value that should be used as character value, default is the {@link Position.character existing value}
     * @return A position where line and character are replaced by the given values.
     */
    with(line, character) {
      return new Position(line ?? this.line, character ?? this.character);
    }
    /**
     * Create a new position relative to this position.
     *
     * @param lineDelta Delta value for the line value, default is `0`.
     * @param characterDelta Delta value for the character value, default is `0`.
     * @return A position which line and character is the sum of the current line and
     * character and the corresponding deltas.
     */
    translate(lineDelta, characterDelta) {
      return new Position(
        this.line + (lineDelta ?? 0),
        this.character + (characterDelta ?? 0)
      );
    }
    /**
     * Return a concise string representation of the position. 0-based.
     * @returns concise representation
     **/
    concise() {
      return `${this.line}:${this.character}`;
    }
    /**
     * Return a concise string representation of the position. 1-based.
     * @returns concise representation
     **/
    conciseOneBased() {
      return `${this.line + 1}:${this.character + 1}`;
    }
    toString() {
      return this.concise();
    }
  }
  class Range {
    /**
     * The start position. It is before or equal to {@link Range.end end}.
     */
    start;
    /**
     * The end position. It is after or equal to {@link Range.start start}.
     */
    end;
    /**
     * Create a new range from a concise string representation.
     * The string should be in the format `start-end`, where both start and end
     * are in the format `line:character`, where both line and character are zero-based.
     *
     * @param concise A concise string representation of a range.
     * @return A range with the given start and end positions.
     */
    static fromConcise(concise) {
      const parts = concise.split("-");
      if (parts.length !== 2) {
        throw new Error(
          `Invalid concise range format: "${concise}". Expected "start-end" format.`
        );
      }
      const start = Position.fromConcise(parts[0]);
      const end = Position.fromConcise(parts[1]);
      return new Range(start, end);
    }
    /**
     * Create a new empty range from a position.
     * @param position A position.
     * @returns A {@link Range}
     */
    static fromPosition(position) {
      return new Range(position, position);
    }
    constructor(...args) {
      const [p1, p2] = (() => {
        if (args.length === 2) {
          return args;
        }
        return [new Position(args[0], args[1]), new Position(args[2], args[3])];
      })();
      if (p1.isBefore(p2)) {
        this.start = p1;
        this.end = p2;
      } else {
        this.start = p2;
        this.end = p1;
      }
    }
    /**
     * `true` if `start` and `end` are equal.
     */
    get isEmpty() {
      return this.start.isEqual(this.end);
    }
    /**
     * `true` if `start.line` and `end.line` are equal.
     */
    get isSingleLine() {
      return this.start.line === this.end.line;
    }
    /**
     * Check if `other` equals this range.
     *
     * @param other A range.
     * @return `true` when start and end are {@link Position.isEqual equal} to
     * start and end of this range.
     */
    isRangeEqual(other) {
      return this.start.isEqual(other.start) && this.end.isEqual(other.end);
    }
    /**
     * Check if a position or a range is contained in this range.
     *
     * @param positionOrRange A position or a range.
     * @return `true` if the position or range is inside or equal
     * to this range.
     */
    contains(positionOrRange) {
      const [start, end] = positionOrRange instanceof Position ? [positionOrRange, positionOrRange] : [positionOrRange.start, positionOrRange.end];
      return start.isAfterOrEqual(this.start) && end.isBeforeOrEqual(this.end);
    }
    /**
     * Intersect `range` with this range and returns a new range.
     * If the ranges are adjacent but non-overlapping, the resulting range is empty.
     * If the ranges have no overlap and are not adjacent, it returns `undefined`.
     *
     * @param other A range.
     * @return A range of the greater start and smaller end positions. Will
     * return undefined when there is no overlap.
     */
    intersection(other) {
      const start = this.start.isAfter(other.start) ? this.start : other.start;
      const end = this.end.isBefore(other.end) ? this.end : other.end;
      return start.isBeforeOrEqual(end) ? new Range(start, end) : void 0;
    }
    /**
     * Compute the union of `other` with this range.
     *
     * @param other A range.
     * @return A range of smaller start position and the greater end position.
     */
    union(other) {
      return new Range(
        this.start.isBefore(other.start) ? this.start : other.start,
        this.end.isAfter(other.end) ? this.end : other.end
      );
    }
    /**
     * Derive a new range from this range.
     * If the resulting range has end before start, they are swapped.
     *
     * @param start A position that should be used as start. The default value is the {@link Range.start current start}.
     * @param end A position that should be used as end. The default value is the {@link Range.end current end}.
     * @return A range derived from this range with the given start and end position.
     */
    with(start, end) {
      return new Range(start ?? this.start, end ?? this.end);
    }
    /**
     * Return a concise string representation of the range. 0-based.
     * @returns concise representation
     **/
    concise() {
      return `${this.start.concise()}-${this.end.concise()}`;
    }
    /**
     * Return a concise string representation of the range. 1-based.
     * @returns concise representation
     **/
    conciseOneBased() {
      return `${this.start.conciseOneBased()}-${this.end.conciseOneBased()}`;
    }
    toString() {
      return `${this.start.concise()}-${this.end.concise()}`;
    }
  }
  function matchAllIterator(text, regex) {
    regex.lastIndex = 0;
    return text.matchAll(regex);
  }
  function matchAll(text, regex, mapfn) {
    return Array.from(matchAllIterator(text, regex), mapfn);
  }
  function matchText(text, regex) {
    return matchAll(text, regex, (match) => ({
      index: match.index,
      text: match[0]
    }));
  }
  function getLeadingWhitespace(text) {
    return text.match(/^\s+/u)?.[0] ?? "";
  }
  function getTrailingWhitespace(text) {
    return text.match(/\s+$/u)?.[0] ?? "";
  }
  class InMemoryTextLine {
    constructor(lineNumber, offset2, text, eol) {
      this.lineNumber = lineNumber;
      this.offset = offset2;
      this.text = text;
      this.isEmptyOrWhitespace = /^\s*$/u.test(text);
      this.lengthIncludingEol = text.length + (eol?.length ?? 0);
      const start = new Position(lineNumber, 0);
      const end = new Position(lineNumber, text.length);
      const endIncludingLineBreak = eol != null ? new Position(lineNumber + 1, 0) : end;
      this.range = new Range(start, end);
      this.rangeIncludingLineBreak = new Range(start, endIncludingLineBreak);
      this.rangeTrimmed = this.isEmptyOrWhitespace ? void 0 : new Range(
        start.translate(void 0, getLeadingWhitespace(text).length),
        end.translate(void 0, -getTrailingWhitespace(text).length)
      );
    }
    lineNumber;
    offset;
    text;
    isEmptyOrWhitespace;
    range;
    rangeIncludingLineBreak;
    rangeTrimmed;
    lengthIncludingEol;
  }
  var t = { 975(t2) {
    function e2(t3) {
      if ("string" != typeof t3) throw new TypeError("Path must be a string. Received " + JSON.stringify(t3));
    }
    function r2(t3, e3) {
      for (var r3, n3 = "", i2 = 0, o2 = -1, h2 = 0, s2 = 0; s2 <= t3.length; ++s2) {
        if (s2 < t3.length) r3 = t3.charCodeAt(s2);
        else {
          if (47 === r3) break;
          r3 = 47;
        }
        if (47 === r3) {
          if (o2 === s2 - 1 || 1 === h2) ;
          else if (o2 !== s2 - 1 && 2 === h2) {
            if (n3.length < 2 || 2 !== i2 || 46 !== n3.charCodeAt(n3.length - 1) || 46 !== n3.charCodeAt(n3.length - 2)) {
              if (n3.length > 2) {
                var a2 = n3.lastIndexOf("/");
                if (a2 !== n3.length - 1) {
                  -1 === a2 ? (n3 = "", i2 = 0) : i2 = (n3 = n3.slice(0, a2)).length - 1 - n3.lastIndexOf("/"), o2 = s2, h2 = 0;
                  continue;
                }
              } else if (2 === n3.length || 1 === n3.length) {
                n3 = "", i2 = 0, o2 = s2, h2 = 0;
                continue;
              }
            }
            e3 && (n3.length > 0 ? n3 += "/.." : n3 = "..", i2 = 2);
          } else n3.length > 0 ? n3 += "/" + t3.slice(o2 + 1, s2) : n3 = t3.slice(o2 + 1, s2), i2 = s2 - o2 - 1;
          o2 = s2, h2 = 0;
        } else 46 === r3 && -1 !== h2 ? ++h2 : h2 = -1;
      }
      return n3;
    }
    var n2 = { resolve: function() {
      for (var t3, n3 = "", i2 = false, o2 = arguments.length - 1; o2 >= -1 && !i2; o2--) {
        var h2;
        o2 >= 0 ? h2 = arguments[o2] : (void 0 === t3 && (t3 = process.cwd()), h2 = t3), e2(h2), 0 !== h2.length && (n3 = h2 + "/" + n3, i2 = 47 === h2.charCodeAt(0));
      }
      return n3 = r2(n3, !i2), i2 ? n3.length > 0 ? "/" + n3 : "/" : n3.length > 0 ? n3 : ".";
    }, normalize: function(t3) {
      if (e2(t3), 0 === t3.length) return ".";
      var n3 = 47 === t3.charCodeAt(0), i2 = 47 === t3.charCodeAt(t3.length - 1);
      return 0 !== (t3 = r2(t3, !n3)).length || n3 || (t3 = "."), t3.length > 0 && i2 && (t3 += "/"), n3 ? "/" + t3 : t3;
    }, isAbsolute: function(t3) {
      return e2(t3), t3.length > 0 && 47 === t3.charCodeAt(0);
    }, join: function() {
      if (0 === arguments.length) return ".";
      for (var t3, r3 = 0; r3 < arguments.length; ++r3) {
        var i2 = arguments[r3];
        e2(i2), i2.length > 0 && (void 0 === t3 ? t3 = i2 : t3 += "/" + i2);
      }
      return void 0 === t3 ? "." : n2.normalize(t3);
    }, relative: function(t3, r3) {
      if (e2(t3), e2(r3), t3 === r3) return "";
      if ((t3 = n2.resolve(t3)) === (r3 = n2.resolve(r3))) return "";
      for (var i2 = 1; i2 < t3.length && 47 === t3.charCodeAt(i2); ++i2) ;
      for (var o2 = t3.length, h2 = o2 - i2, s2 = 1; s2 < r3.length && 47 === r3.charCodeAt(s2); ++s2) ;
      for (var a2 = r3.length - s2, c2 = h2 < a2 ? h2 : a2, f2 = -1, u2 = 0; u2 <= c2; ++u2) {
        if (u2 === c2) {
          if (a2 > c2) {
            if (47 === r3.charCodeAt(s2 + u2)) return r3.slice(s2 + u2 + 1);
            if (0 === u2) return r3.slice(s2 + u2);
          } else h2 > c2 && (47 === t3.charCodeAt(i2 + u2) ? f2 = u2 : 0 === u2 && (f2 = 0));
          break;
        }
        var l2 = t3.charCodeAt(i2 + u2);
        if (l2 !== r3.charCodeAt(s2 + u2)) break;
        47 === l2 && (f2 = u2);
      }
      var g2 = "";
      for (u2 = i2 + f2 + 1; u2 <= o2; ++u2) u2 !== o2 && 47 !== t3.charCodeAt(u2) || (0 === g2.length ? g2 += ".." : g2 += "/..");
      return g2.length > 0 ? g2 + r3.slice(s2 + f2) : (s2 += f2, 47 === r3.charCodeAt(s2) && ++s2, r3.slice(s2));
    }, _makeLong: function(t3) {
      return t3;
    }, dirname: function(t3) {
      if (e2(t3), 0 === t3.length) return ".";
      for (var r3 = t3.charCodeAt(0), n3 = 47 === r3, i2 = -1, o2 = true, h2 = t3.length - 1; h2 >= 1; --h2) if (47 === (r3 = t3.charCodeAt(h2))) {
        if (!o2) {
          i2 = h2;
          break;
        }
      } else o2 = false;
      return -1 === i2 ? n3 ? "/" : "." : n3 && 1 === i2 ? "//" : t3.slice(0, i2);
    }, basename: function(t3, r3) {
      if (void 0 !== r3 && "string" != typeof r3) throw new TypeError('"ext" argument must be a string');
      e2(t3);
      var n3, i2 = 0, o2 = -1, h2 = true;
      if (void 0 !== r3 && r3.length > 0 && r3.length <= t3.length) {
        if (r3.length === t3.length && r3 === t3) return "";
        var s2 = r3.length - 1, a2 = -1;
        for (n3 = t3.length - 1; n3 >= 0; --n3) {
          var c2 = t3.charCodeAt(n3);
          if (47 === c2) {
            if (!h2) {
              i2 = n3 + 1;
              break;
            }
          } else -1 === a2 && (h2 = false, a2 = n3 + 1), s2 >= 0 && (c2 === r3.charCodeAt(s2) ? -1 === --s2 && (o2 = n3) : (s2 = -1, o2 = a2));
        }
        return i2 === o2 ? o2 = a2 : -1 === o2 && (o2 = t3.length), t3.slice(i2, o2);
      }
      for (n3 = t3.length - 1; n3 >= 0; --n3) if (47 === t3.charCodeAt(n3)) {
        if (!h2) {
          i2 = n3 + 1;
          break;
        }
      } else -1 === o2 && (h2 = false, o2 = n3 + 1);
      return -1 === o2 ? "" : t3.slice(i2, o2);
    }, extname: function(t3) {
      e2(t3);
      for (var r3 = -1, n3 = 0, i2 = -1, o2 = true, h2 = 0, s2 = t3.length - 1; s2 >= 0; --s2) {
        var a2 = t3.charCodeAt(s2);
        if (47 !== a2) -1 === i2 && (o2 = false, i2 = s2 + 1), 46 === a2 ? -1 === r3 ? r3 = s2 : 1 !== h2 && (h2 = 1) : -1 !== r3 && (h2 = -1);
        else if (!o2) {
          n3 = s2 + 1;
          break;
        }
      }
      return -1 === r3 || -1 === i2 || 0 === h2 || 1 === h2 && r3 === i2 - 1 && r3 === n3 + 1 ? "" : t3.slice(r3, i2);
    }, format: function(t3) {
      if (null === t3 || "object" != typeof t3) throw new TypeError('The "pathObject" argument must be of type Object. Received type ' + typeof t3);
      return (function(t4, e3) {
        var r3 = e3.dir || e3.root, n3 = e3.base || (e3.name || "") + (e3.ext || "");
        return r3 ? r3 === e3.root ? r3 + n3 : r3 + "/" + n3 : n3;
      })(0, t3);
    }, parse: function(t3) {
      e2(t3);
      var r3 = { root: "", dir: "", base: "", ext: "", name: "" };
      if (0 === t3.length) return r3;
      var n3, i2 = t3.charCodeAt(0), o2 = 47 === i2;
      o2 ? (r3.root = "/", n3 = 1) : n3 = 0;
      for (var h2 = -1, s2 = 0, a2 = -1, c2 = true, f2 = t3.length - 1, u2 = 0; f2 >= n3; --f2) if (47 !== (i2 = t3.charCodeAt(f2))) -1 === a2 && (c2 = false, a2 = f2 + 1), 46 === i2 ? -1 === h2 ? h2 = f2 : 1 !== u2 && (u2 = 1) : -1 !== h2 && (u2 = -1);
      else if (!c2) {
        s2 = f2 + 1;
        break;
      }
      return -1 === h2 || -1 === a2 || 0 === u2 || 1 === u2 && h2 === a2 - 1 && h2 === s2 + 1 ? -1 !== a2 && (r3.base = r3.name = 0 === s2 && o2 ? t3.slice(1, a2) : t3.slice(s2, a2)) : (0 === s2 && o2 ? (r3.name = t3.slice(1, h2), r3.base = t3.slice(1, a2)) : (r3.name = t3.slice(s2, h2), r3.base = t3.slice(s2, a2)), r3.ext = t3.slice(h2, a2)), s2 > 0 ? r3.dir = t3.slice(0, s2 - 1) : o2 && (r3.dir = "/"), r3;
    }, sep: "/", delimiter: ":", win32: null, posix: null };
    n2.posix = n2, t2.exports = n2;
  } }, e = {};
  function r(n2) {
    var i2 = e[n2];
    if (void 0 !== i2) return i2.exports;
    var o2 = e[n2] = { exports: {} };
    return t[n2](o2, o2.exports, r), o2.exports;
  }
  let n;
  if (r.d = (t2, e2) => {
    for (var n2 in e2) r.o(e2, n2) && !r.o(t2, n2) && Object.defineProperty(t2, n2, { enumerable: true, get: e2[n2] });
  }, r.o = (t2, e2) => Object.prototype.hasOwnProperty.call(t2, e2), "object" == typeof process) n = "win32" === process.platform;
  else if ("object" == typeof navigator) {
    let t2 = navigator.userAgent;
    n = t2.indexOf("Windows") >= 0;
  }
  const i = /^\w[\w\d+.-]*$/, o = /^\//, h = /^\/\//;
  function s(t2, e2) {
    if (!t2.scheme && e2) throw new Error(`[UriError]: Scheme is missing: {scheme: "", authority: "${t2.authority}", path: "${t2.path}", query: "${t2.query}", fragment: "${t2.fragment}"}`);
    if (t2.scheme && !i.test(t2.scheme)) throw new Error("[UriError]: Scheme contains illegal characters.");
    if (t2.path) {
      if (t2.authority) {
        if (!o.test(t2.path)) throw new Error('[UriError]: If a URI contains an authority component, then the path component must either be empty or begin with a slash ("/") character');
      } else if (h.test(t2.path)) throw new Error('[UriError]: If a URI does not contain an authority component, then the path cannot begin with two slash characters ("//")');
    }
  }
  const a = "", c = "/", f = /^(([^:/?#]+?):)?(\/\/([^/?#]*))?([^?#]*)(\?([^#]*))?(#(.*))?/;
  class u {
    static isUri(t2) {
      return t2 instanceof u || !!t2 && "string" == typeof t2.authority && "string" == typeof t2.fragment && "string" == typeof t2.path && "string" == typeof t2.query && "string" == typeof t2.scheme && "string" == typeof t2.fsPath && "function" == typeof t2.with && "function" == typeof t2.toString;
    }
    scheme;
    authority;
    path;
    query;
    fragment;
    constructor(t2, e2, r2, n2, i2, o2 = false) {
      "object" == typeof t2 ? (this.scheme = t2.scheme || a, this.authority = t2.authority || a, this.path = t2.path || a, this.query = t2.query || a, this.fragment = t2.fragment || a) : (this.scheme = /* @__PURE__ */ (function(t3, e3) {
        return t3 || e3 ? t3 : "file";
      })(t2, o2), this.authority = e2 || a, this.path = (function(t3, e3) {
        switch (t3) {
          case "https":
          case "http":
          case "file":
            e3 ? e3[0] !== c && (e3 = c + e3) : e3 = c;
        }
        return e3;
      })(this.scheme, r2 || a), this.query = n2 || a, this.fragment = i2 || a, s(this, o2));
    }
    get fsPath() {
      return y(this);
    }
    with(t2) {
      if (!t2) return this;
      let { scheme: e2, authority: r2, path: n2, query: i2, fragment: o2 } = t2;
      return void 0 === e2 ? e2 = this.scheme : null === e2 && (e2 = a), void 0 === r2 ? r2 = this.authority : null === r2 && (r2 = a), void 0 === n2 ? n2 = this.path : null === n2 && (n2 = a), void 0 === i2 ? i2 = this.query : null === i2 && (i2 = a), void 0 === o2 ? o2 = this.fragment : null === o2 && (o2 = a), e2 === this.scheme && r2 === this.authority && n2 === this.path && i2 === this.query && o2 === this.fragment ? this : new g(e2, r2, n2, i2, o2);
    }
    static parse(t2, e2 = false) {
      const r2 = f.exec(t2);
      return r2 ? new g(r2[2] || a, A(r2[4] || a), A(r2[5] || a), A(r2[7] || a), A(r2[9] || a), e2) : new g(a, a, a, a, a);
    }
    static file(t2) {
      let e2 = a;
      if (n && (t2 = t2.replace(/\\/g, c)), t2[0] === c && t2[1] === c) {
        const r2 = t2.indexOf(c, 2);
        -1 === r2 ? (e2 = t2.substring(2), t2 = c) : (e2 = t2.substring(2, r2), t2 = t2.substring(r2) || c);
      }
      return new g("file", e2, t2, a, a);
    }
    static from(t2) {
      const e2 = new g(t2.scheme, t2.authority, t2.path, t2.query, t2.fragment);
      return s(e2, true), e2;
    }
    toString(t2 = false) {
      return v(this, t2);
    }
    toJSON() {
      return this;
    }
    static revive(t2) {
      if (t2) {
        if (t2 instanceof u) return t2;
        {
          const e2 = new g(t2);
          return e2._formatted = t2.external, e2._fsPath = t2._sep === l ? t2.fsPath : null, e2;
        }
      }
      return t2;
    }
  }
  const l = n ? 1 : void 0;
  class g extends u {
    _formatted = null;
    _fsPath = null;
    get fsPath() {
      return this._fsPath || (this._fsPath = y(this)), this._fsPath;
    }
    toString(t2 = false) {
      return t2 ? v(this, true) : (this._formatted || (this._formatted = v(this, false)), this._formatted);
    }
    toJSON() {
      const t2 = { $mid: 1 };
      return this._fsPath && (t2.fsPath = this._fsPath, t2._sep = l), this._formatted && (t2.external = this._formatted), this.path && (t2.path = this.path), this.scheme && (t2.scheme = this.scheme), this.authority && (t2.authority = this.authority), this.query && (t2.query = this.query), this.fragment && (t2.fragment = this.fragment), t2;
    }
  }
  const p = { 58: "%3A", 47: "%2F", 63: "%3F", 35: "%23", 91: "%5B", 93: "%5D", 64: "%40", 33: "%21", 36: "%24", 38: "%26", 39: "%27", 40: "%28", 41: "%29", 42: "%2A", 43: "%2B", 44: "%2C", 59: "%3B", 61: "%3D", 32: "%20" };
  function d(t2, e2, r2) {
    let n2, i2 = -1;
    for (let o2 = 0; o2 < t2.length; o2++) {
      const h2 = t2.charCodeAt(o2);
      if (h2 >= 97 && h2 <= 122 || h2 >= 65 && h2 <= 90 || h2 >= 48 && h2 <= 57 || 45 === h2 || 46 === h2 || 95 === h2 || 126 === h2 || e2 && 47 === h2 || r2 && 91 === h2 || r2 && 93 === h2 || r2 && 58 === h2) -1 !== i2 && (n2 += encodeURIComponent(t2.substring(i2, o2)), i2 = -1), void 0 !== n2 && (n2 += t2.charAt(o2));
      else {
        void 0 === n2 && (n2 = t2.substr(0, o2));
        const e3 = p[h2];
        void 0 !== e3 ? (-1 !== i2 && (n2 += encodeURIComponent(t2.substring(i2, o2)), i2 = -1), n2 += e3) : -1 === i2 && (i2 = o2);
      }
    }
    return -1 !== i2 && (n2 += encodeURIComponent(t2.substring(i2))), void 0 !== n2 ? n2 : t2;
  }
  function m(t2) {
    let e2;
    for (let r2 = 0; r2 < t2.length; r2++) {
      const n2 = t2.charCodeAt(r2);
      35 === n2 || 63 === n2 ? (void 0 === e2 && (e2 = t2.substr(0, r2)), e2 += p[n2]) : void 0 !== e2 && (e2 += t2[r2]);
    }
    return void 0 !== e2 ? e2 : t2;
  }
  function y(t2, e2) {
    let r2;
    return r2 = t2.authority && t2.path.length > 1 && "file" === t2.scheme ? `//${t2.authority}${t2.path}` : 47 === t2.path.charCodeAt(0) && (t2.path.charCodeAt(1) >= 65 && t2.path.charCodeAt(1) <= 90 || t2.path.charCodeAt(1) >= 97 && t2.path.charCodeAt(1) <= 122) && 58 === t2.path.charCodeAt(2) ? t2.path[1].toLowerCase() + t2.path.substr(2) : t2.path, n && (r2 = r2.replace(/\//g, "\\")), r2;
  }
  function v(t2, e2) {
    const r2 = e2 ? m : d;
    let n2 = "", { scheme: i2, authority: o2, path: h2, query: s2, fragment: a2 } = t2;
    if (i2 && (n2 += i2, n2 += ":"), (o2 || "file" === i2) && (n2 += c, n2 += c), o2) {
      let t3 = o2.indexOf("@");
      if (-1 !== t3) {
        const e3 = o2.substr(0, t3);
        o2 = o2.substr(t3 + 1), t3 = e3.lastIndexOf(":"), -1 === t3 ? n2 += r2(e3, false, false) : (n2 += r2(e3.substr(0, t3), false, false), n2 += ":", n2 += r2(e3.substr(t3 + 1), false, true)), n2 += "@";
      }
      o2 = o2.toLowerCase(), t3 = o2.lastIndexOf(":"), -1 === t3 ? n2 += r2(o2, false, true) : (n2 += r2(o2.substr(0, t3), false, true), n2 += o2.substr(t3));
    }
    if (h2) {
      if (h2.length >= 3 && 47 === h2.charCodeAt(0) && 58 === h2.charCodeAt(2)) {
        const t3 = h2.charCodeAt(1);
        t3 >= 65 && t3 <= 90 && (h2 = `/${String.fromCharCode(t3 + 32)}:${h2.substr(3)}`);
      } else if (h2.length >= 2 && 58 === h2.charCodeAt(1)) {
        const t3 = h2.charCodeAt(0);
        t3 >= 65 && t3 <= 90 && (h2 = `${String.fromCharCode(t3 + 32)}:${h2.substr(2)}`);
      }
      n2 += r2(h2, true, false);
    }
    return s2 && (n2 += "?", n2 += r2(s2, false, false)), a2 && (n2 += "#", n2 += e2 ? a2 : d(a2, false, false)), n2;
  }
  function b(t2) {
    try {
      return decodeURIComponent(t2);
    } catch {
      return t2.length > 3 ? t2.substr(0, 3) + b(t2.substr(3)) : t2;
    }
  }
  const C = /(%[0-9A-Za-z][0-9A-Za-z])+/g;
  function A(t2) {
    return t2.match(C) ? t2.replace(C, (t3) => b(t3)) : t2;
  }
  var w = r(975);
  const x = w.posix || w, P = "/";
  var _;
  !(function(t2) {
    t2.joinPath = function(t3, ...e2) {
      return t3.with({ path: x.join(t3.path, ...e2) });
    }, t2.resolvePath = function(t3, ...e2) {
      let r2 = t3.path, n2 = false;
      r2[0] !== P && (r2 = P + r2, n2 = true);
      let i2 = x.resolve(r2, ...e2);
      return n2 && i2[0] === P && !t3.authority && (i2 = i2.substring(1)), t3.with({ path: i2 });
    }, t2.dirname = function(t3) {
      if (0 === t3.path.length || t3.path === P) return t3;
      let e2 = x.dirname(t3.path);
      return 1 === e2.length && 46 === e2.charCodeAt(0) && (e2 = ""), t3.with({ path: e2 });
    }, t2.basename = function(t3) {
      return x.basename(t3.path);
    }, t2.extname = function(t3) {
      return x.extname(t3.path);
    };
  })(_ || (_ = {}));
  class Selection extends Range {
    /**
     * The position at which the selection starts.
     * This position might be before or after {@link Selection.active active}.
     */
    anchor;
    /**
     * The position of the cursor.
     * This position might be before or after {@link Selection.anchor anchor}.
     */
    active;
    /**
     * Is true if active position is before anchor position.
     */
    get isReversed() {
      return this.active.isBefore(this.anchor);
    }
    constructor(...args) {
      const [anchor, active] = (() => {
        if (args.length === 2) {
          return args;
        }
        return [new Position(args[0], args[1]), new Position(args[2], args[3])];
      })();
      super(anchor, active);
      this.anchor = anchor;
      this.active = active;
    }
    /**
     * Create a selection from a range. By default, the selection will not be reversed, but you can set `isReversed` to `true` to create a reversed selection.
     *
     * @param range A range.
     * @param isReversed Whether the selection should be reversed. Defaults to `false`.
     * @returns A selection created from the given range.
     */
    static fromRange(range2, isReversed = false) {
      return isReversed ? new Selection(range2.end, range2.start) : new Selection(range2.start, range2.end);
    }
    /**
     * Check if `other` equals this range.
     *
     * @param other A selection.
     * @return `true` when anchor and active are {@link Position.isEqual equal} to
     * anchor and active of this range.
     */
    isEqual(other) {
      return this.anchor.isEqual(other.anchor) && this.active.isEqual(other.active);
    }
    /**
     * Return a concise string representation of the selection. 0-based.
     * @returns concise representation
     **/
    concise() {
      return `${this.anchor.concise()}->${this.active.concise()}`;
    }
    /**
     * Return a concise string representation of the selection. 1-based.
     * @returns concise representation
     **/
    conciseOneBased() {
      return `${this.start.conciseOneBased()}->${this.end.conciseOneBased()}`;
    }
    toString() {
      return this.concise();
    }
  }
  const hatColorReferences = {
    blue: {
      name: "Blue",
      defaultSpokenForm: "blue"
    },
    green: {
      name: "Green",
      defaultSpokenForm: "green"
    },
    red: {
      name: "Red",
      defaultSpokenForm: "red"
    },
    pink: {
      name: "Pink",
      defaultSpokenForm: "pink"
    },
    yellow: {
      name: "Yellow",
      defaultSpokenForm: "yellow"
    },
    userColor1: {
      name: "User color 1",
      defaultSpokenForm: "navy",
      visibility: "disabledByDefault"
    },
    userColor2: {
      name: "User color 2",
      defaultSpokenForm: "apricot",
      visibility: "disabledByDefault"
    },
    userColor3: {
      name: "User color 3",
      defaultSpokenForm: "user color three",
      visibility: "disabledByDefault"
    },
    userColor4: {
      name: "User color 4",
      defaultSpokenForm: "user color four",
      visibility: "disabledByDefault"
    }
  };
  const hatShapeReferences = {
    ex: {
      name: "Ex",
      defaultSpokenForm: "ex",
      visibility: "disabledByDefault"
    },
    fox: {
      name: "Fox",
      defaultSpokenForm: "fox",
      visibility: "disabledByDefault"
    },
    wing: {
      name: "Wing",
      defaultSpokenForm: "wing",
      visibility: "disabledByDefault"
    },
    hole: {
      name: "Hole",
      defaultSpokenForm: "hole",
      visibility: "disabledByDefault"
    },
    frame: {
      name: "Frame",
      defaultSpokenForm: "frame",
      visibility: "disabledByDefault"
    },
    curve: {
      name: "Curve",
      defaultSpokenForm: "curve",
      visibility: "disabledByDefault"
    },
    eye: {
      name: "Eye",
      defaultSpokenForm: "eye",
      visibility: "disabledByDefault"
    },
    play: {
      name: "Play",
      defaultSpokenForm: "play",
      visibility: "disabledByDefault"
    },
    crosshairs: {
      name: "Crosshairs",
      defaultSpokenForm: "cross",
      visibility: "disabledByDefault"
    },
    bolt: {
      name: "Bolt",
      defaultSpokenForm: "bolt",
      visibility: "disabledByDefault"
    }
  };
  const offset = "a".codePointAt(0);
  const alphabet = Object.fromEntries(
    [
      "air",
      "bat",
      "cap",
      "drum",
      "each",
      "fine",
      "gust",
      "harp",
      "sit",
      "jury",
      "crunch",
      "look",
      "made",
      "near",
      "odd",
      "pit",
      "quench",
      "red",
      "sun",
      "trap",
      "urge",
      "vest",
      "whale",
      "plex",
      "yank",
      "zip"
    ].map((word, index) => [String.fromCodePoint(offset + index), word])
  );
  const digits = Object.fromEntries(
    [
      "zero",
      "one",
      "two",
      "three",
      "four",
      "five",
      "six",
      "seven",
      "eight",
      "nine"
    ].map((word, index) => [index.toString(), word])
  );
  const symbols = {
    ".": "dot",
    ",": "comma",
    ";": "semicolon",
    ":": "colon",
    "!": "bang",
    "*": "asterisk",
    "@": "at sign",
    "&": "ampersand",
    "?": "question",
    "/": "slash",
    "\\": "backslash",
    "-": "dash",
    "=": "equals",
    "+": "plus",
    "~": "tilde",
    _: "underscore",
    "#": "hash",
    "%": "percent",
    "^": "caret",
    "|": "pipe",
    $: "dollar",
    "£": "pound",
    "'": "quote",
    '"': "double quote",
    "`": "back tick",
    "(": "paren",
    ")": "right paren",
    "{": "brace",
    "}": "right brace",
    "[": "square",
    "]": "right square",
    "<": "angle",
    ">": "right angle"
  };
  const graphemeDefaultSpokenForms = {
    ...alphabet,
    ...digits,
    ...symbols
  };
  const VAR_SPOKEN_FORM = "<spokenForm>";
  const VAR_TARGET = "<target>";
  const VAR_TARGET_1 = "<target 1>";
  const VAR_TARGET_2 = "<target 2>";
  const VAR_DESTINATION = "<destination>";
  const VAR_SCOPE = "<scope>";
  const VAR_SNIPPET = "<snippet>";
  const VAR_PAIR = "<pair>";
  const VAR_FORMATTER = "<formatter>";
  const VAR_NUMBER = "<number>";
  const VAR_ORDINAL = "<ordinal>";
  const VAR_MODIFIER = "<modifier>";
  const VAR_CHARACTER = "<character>";
  const TARGET = `${hatColorReferences.blue.defaultSpokenForm} ${graphemeDefaultSpokenForms.a}`;
  const TARGET_DESC = "token containing letter `a` with a blue hat";
  const TARGET_2 = `${hatColorReferences.green.defaultSpokenForm} ${graphemeDefaultSpokenForms.b}`;
  const TARGET_2_DESC = "token containing letter `b` with a green hat";
  const TARGET_NUMBER = `${hatColorReferences.blue.defaultSpokenForm} ${graphemeDefaultSpokenForms["5"]}`;
  const TARGET_NUMBER_DESC = "token containing number `5` with a blue hat";
  const SET_SELECTION = "take";
  const REMOVE = "chuck";
  const EVERY$1 = "every";
  const LINE = "line";
  const ITEM$1 = "item";
  const STATEMENT = "state";
  const FORMATTER_CAMEL = "camel";
  const SNIPPET_IF = "if";
  const pairedDelimiterReferences = {
    doubleQuotes: {
      name: "double quotes",
      defaultSpokenForm: "quad",
      index: 0,
      isSingleLine: true,
      delimiters: ['"', '"'],
      matchingDelimiters: ['"', '"'],
      languageOverrides: {
        lua: {
          // FIXME: Add special double square brackets
          // see https://github.com/cursorless-dev/cursorless/pull/2012#issuecomment-1808214409
          // see also https://github.com/cursorless-dev/cursorless/issues/1812#issuecomment-1691493746
          matchingDelimiters: [
            ['"', "[["],
            ['"', "]]"]
          ],
          isSingleLine: false
        },
        ruby: {
          isSingleLine: false
        },
        clojure: {
          isSingleLine: false
        },
        csharp: {
          matchingDelimiters: [
            ['@"', '"'],
            ['"', '"']
          ],
          isSingleLine: false
        }
      }
    },
    singleQuotes: {
      name: "single quotes",
      defaultSpokenForm: "twin",
      index: 1,
      isSingleLine: true,
      delimiters: ["'", "'"],
      matchingDelimiters: ["'", "'"],
      languageOverrides: {
        nix: {
          matchingDelimiters: ["''", "''"],
          isSingleLine: false
        }
      }
    },
    backtickQuotes: {
      name: "backtick quotes",
      defaultSpokenForm: "skis",
      index: 2,
      isSingleLine: false,
      delimiters: ["`", "`"],
      matchingDelimiters: ["`", "`"]
    },
    parentheses: {
      name: "parentheses",
      defaultSpokenForm: "round",
      index: 3,
      isSingleLine: false,
      delimiters: ["(", ")"],
      matchingDelimiters: [["(", "$("], ")"]
    },
    curlyBrackets: {
      name: "curly brackets",
      defaultSpokenForm: "curly",
      index: 4,
      isSingleLine: false,
      delimiters: ["{", "}"],
      matchingDelimiters: [["{", "${"], "}"]
    },
    squareBrackets: {
      name: "square brackets",
      defaultSpokenForm: "box",
      index: 5,
      isSingleLine: false,
      delimiters: ["[", "]"],
      matchingDelimiters: ["[", "]"]
    },
    angleBrackets: {
      name: "angle brackets",
      defaultSpokenForm: "diamond",
      index: 6,
      isSingleLine: false,
      delimiters: ["<", ">"],
      matchingDelimiters: [
        ["</", "<"],
        [">", "/>"]
      ]
    },
    escapedDoubleQuotes: {
      name: "escaped double quotes",
      defaultSpokenForm: "escaped quad",
      index: 7,
      isSingleLine: true,
      delimiters: [String.raw`\"`, String.raw`\"`],
      matchingDelimiters: [String.raw`\"`, String.raw`\"`]
    },
    escapedSingleQuotes: {
      name: "escaped single quotes",
      defaultSpokenForm: "escaped twin",
      index: 8,
      isSingleLine: true,
      delimiters: [String.raw`\'`, String.raw`\'`],
      matchingDelimiters: [String.raw`\'`, String.raw`\'`]
    },
    escapedParentheses: {
      name: "escaped parentheses",
      defaultSpokenForm: "escaped round",
      index: 9,
      isSingleLine: false,
      delimiters: [String.raw`\(`, String.raw`\)`],
      matchingDelimiters: [String.raw`\(`, String.raw`\)`]
    },
    whitespace: {
      name: "space",
      defaultSpokenForm: "void",
      index: 10,
      isSingleLine: false,
      delimiters: [" ", " "],
      matchingDelimiters: null
    },
    any: {
      name: "any",
      defaultSpokenForm: "pair",
      index: 11,
      isSingleLine: false,
      delimiters: null,
      matchingDelimiters: [[], []]
    },
    escapedSquareBrackets: {
      name: "escaped square brackets",
      defaultSpokenForm: "escaped box",
      index: null,
      isSingleLine: false,
      delimiters: [String.raw`\[`, String.raw`\]`],
      matchingDelimiters: [String.raw`\[`, String.raw`\]`]
    },
    tripleDoubleQuotes: {
      name: "triple double quotes",
      defaultSpokenForm: "triple quad",
      visibility: "private",
      index: null,
      isSingleLine: false,
      delimiters: ['"""', '"""'],
      matchingDelimiters: [[], []],
      languageOverrides: {
        python: {
          matchingDelimiters: ['"""', '"""']
        },
        ruby: {
          matchingDelimiters: ["%Q(", ")"]
        }
      }
    },
    tripleSingleQuotes: {
      name: "triple single quotes",
      defaultSpokenForm: "triple twin",
      visibility: "private",
      index: null,
      isSingleLine: false,
      delimiters: ["'''", "'''"],
      matchingDelimiters: [[], []],
      languageOverrides: {
        python: {
          matchingDelimiters: ["'''", "'''"]
        }
      }
    },
    tripleBacktickQuotes: {
      name: "triple backtick quotes",
      defaultSpokenForm: "triple skis",
      visibility: "private",
      index: null,
      isSingleLine: false,
      delimiters: ["```", "```"],
      matchingDelimiters: [[], []],
      languageOverrides: {
        markdown: {
          matchingDelimiters: ["```", "```"]
        }
      }
    },
    string: {
      name: "string",
      defaultSpokenForm: "string",
      index: null,
      isSingleLine: false,
      delimiters: null,
      matchingDelimiters: [[], []]
    },
    collectionBoundary: {
      name: "collection boundary",
      defaultSpokenForm: "collection boundary",
      visibility: "private",
      index: null,
      isSingleLine: false,
      delimiters: null,
      matchingDelimiters: [[], []]
    }
  };
  const ordinalDefaultSpokenForms = [
    "zeroth",
    "first",
    "second",
    "third",
    "fourth",
    "fifth",
    "sixth",
    "seventh",
    "eighth",
    "ninth",
    "tenth",
    "eleventh",
    "twelfth",
    "thirteenth",
    "fourteenth",
    "fifteenth",
    "sixteenth",
    "seventeenth",
    "eighteenth",
    "nineteenth",
    "twentieth"
  ];
  const DEFAULT_PATTERN$2 = VAR_SPOKEN_FORM;
  const PARENTHESES = pairedDelimiterReferences.parentheses.defaultSpokenForm;
  const THREE = graphemeDefaultSpokenForms["3"];
  const EXTEND_THROUGH_END_OF = "past end of";
  const THIRD = ordinalDefaultSpokenForms[3];
  const PREVIOUS = "previous";
  const NEXT$2 = "next";
  const BACKWARD = "backward";
  const FORWARD = "forward";
  const FIRST$1 = "first";
  const LAST$1 = "last";
  const PASTE = "paste";
  const BRING = "bring";
  const FROM = "from";
  const GRAND = "grand";
  const AFTER$1 = "after";
  const TO$1 = "to";
  const INSTANCE$1 = "instance";
  const VALUE$1 = "value";
  const ITERATION_SCOPE_DESCRIPTION = "The iteration scope depends on the scope type. For example, functions iterate within a class, tokens within a line, and characters within a token.";
  const modifierExtraReferences = {
    first: {
      defaultSpokenForm: FIRST$1
    },
    last: {
      defaultSpokenForm: LAST$1
    },
    previous: {
      defaultSpokenForm: PREVIOUS
    },
    next: {
      defaultSpokenForm: NEXT$2
    },
    forward: {
      defaultSpokenForm: FORWARD
    },
    backward: {
      defaultSpokenForm: BACKWARD
    },
    ancestor: {
      defaultSpokenForm: GRAND
    }
  };
  const modifierReferences = {
    // Group: containing
    containingScope: {
      name: "Containing scope",
      group: { id: "containing", index: 0 },
      description: 'Expands a target to the containing instance of a scope. When the input is `"this"` with multiple selections, Cursorless expands each selection independently.',
      syntaxes: [
        {
          pattern: VAR_SCOPE,
          description: `Containing instance of ${VAR_SCOPE}.`,
          cheatsheet: `Containing instance of ${VAR_SCOPE}`
        }
      ],
      examples: [
        {
          command: `${SET_SELECTION} ${STATEMENT} ${TARGET}`,
          description: `Selects the statement containing the ${TARGET_DESC}.`
        }
      ]
    },
    everyScope: {
      name: "Every scope",
      defaultSpokenForm: EVERY$1,
      group: { id: "containing", index: 1 },
      description: "Selects all matching sibling scopes. It can also prefix an ordinal or relative modifier to return separate targets instead of one contiguous range.",
      syntaxes: [
        {
          pattern: `${VAR_SPOKEN_FORM} ${VAR_SCOPE}`,
          description: `Every instance of ${VAR_SCOPE}.`,
          cheatsheet: `Every instance of ${VAR_SCOPE}`
        }
      ],
      examples: [
        {
          command: `${SET_SELECTION} ${VAR_SPOKEN_FORM} ${ITEM$1} ${TARGET}`,
          description: `Selects every item in the map containing the ${TARGET_DESC}.`
        }
      ]
    },
    ancestor: {
      name: "Ancestor",
      defaultSpokenForm: GRAND,
      group: { id: "containing", index: 2 },
      description: 'Selects the parent of a containing scope. Repeat `"grand"` to walk up more than one parent level.',
      syntaxes: [
        {
          pattern: `${VAR_SPOKEN_FORM} ${VAR_SCOPE}`,
          description: `Parent of the containing instance of ${VAR_SCOPE}.`,
          cheatsheet: `Parent of the containing instance of ${VAR_SCOPE}`
        }
      ],
      examples: [
        {
          command: `${SET_SELECTION} ${VAR_SPOKEN_FORM} ${STATEMENT} ${TARGET}`,
          description: `Selects the parent statement of the statement containing the ${TARGET_DESC}.`
        },
        {
          command: `${SET_SELECTION} ${VAR_SPOKEN_FORM} ${VAR_SPOKEN_FORM} ${STATEMENT} ${TARGET}`,
          description: `Selects the grandparent statement of the statement containing the ${TARGET_DESC}.`
        }
      ]
    },
    // Group: ordinal
    ordinalScope: {
      name: "Ordinal scope",
      group: { id: "ordinal", index: 0 },
      description: `${ITERATION_SCOPE_DESCRIPTION}

Without \`"every"\`, plural ordinal forms produce one contiguous range. Prefix them with \`"every"\` to produce separate targets instead.

<div className="dark-mode-invert">

![Relative and ordinal modifier diagram](../images/relative_ordinal.png)

</div>`,
      syntaxes: [
        {
          pattern: `${VAR_ORDINAL} ${VAR_SCOPE}`,
          description: `${VAR_ORDINAL} instance of ${VAR_SCOPE} in iteration scope.`,
          cheatsheet: `${VAR_ORDINAL} instance of ${VAR_SCOPE} in iteration scope`
        },
        {
          pattern: `${VAR_ORDINAL} ${LAST$1} ${VAR_SCOPE}`,
          description: `${VAR_ORDINAL}-to-last instance of ${VAR_SCOPE} in iteration scope.`,
          cheatsheet: `${VAR_ORDINAL}-to-last instance of ${VAR_SCOPE} in iteration scope`
        },
        {
          pattern: `${FIRST$1} ${VAR_NUMBER} ${VAR_SCOPE}s`,
          description: `First ${VAR_NUMBER} instances of ${VAR_SCOPE} in iteration scope, as contiguous range.`,
          cheatsheet: `First ${VAR_NUMBER} instances of ${VAR_SCOPE} in iteration scope, as contiguous range`
        },
        {
          pattern: `${EVERY$1} ${FIRST$1} ${VAR_NUMBER} ${VAR_SCOPE}s`,
          description: `First ${VAR_NUMBER} instances of ${VAR_SCOPE} in iteration scope, as individual targets.`,
          cheatsheet: `First ${VAR_NUMBER} instances of ${VAR_SCOPE} in iteration scope, as individual targets`
        },
        {
          pattern: `${LAST$1} ${VAR_NUMBER} ${VAR_SCOPE}s`,
          description: `Last ${VAR_NUMBER} instances of ${VAR_SCOPE} in iteration scope, as contiguous range.`,
          cheatsheet: `Last ${VAR_NUMBER} instances of ${VAR_SCOPE} in iteration scope, as contiguous range`
        },
        {
          pattern: `${EVERY$1} ${LAST$1} ${VAR_NUMBER} ${VAR_SCOPE}s`,
          description: `Last ${VAR_NUMBER} instances of ${VAR_SCOPE} in iteration scope, as individual targets.`,
          cheatsheet: `Last ${VAR_NUMBER} instances of ${VAR_SCOPE} in iteration scope, as individual targets`
        }
      ],
      examples: [
        {
          command: `${SET_SELECTION} ${THIRD} ${STATEMENT}`,
          description: "Selects the third statement in the iteration scope."
        },
        {
          command: `${SET_SELECTION} ${THIRD} ${LAST$1} ${STATEMENT}`,
          description: "Selects the third-to-last statement in the iteration scope."
        },
        {
          command: `${SET_SELECTION} ${FIRST$1} ${THREE} ${STATEMENT}s`,
          description: "Selects a contiguous range containing the first three statements in the iteration scope."
        },
        {
          command: `${SET_SELECTION} ${EVERY$1} ${FIRST$1} ${THREE} ${STATEMENT}s`,
          description: "Selects the first three statements in the iteration scope as individual targets."
        },
        {
          command: `${SET_SELECTION} ${LAST$1} ${THREE} ${STATEMENT}s`,
          description: "Selects a contiguous range containing the last three statements in the iteration scope."
        },
        {
          command: `${SET_SELECTION} ${EVERY$1} ${LAST$1} ${THREE} ${STATEMENT}s`,
          description: "Selects the last three statements in the iteration scope as individual targets."
        }
      ]
    },
    // Group: relative
    relativeScope: {
      name: "Relative scope",
      group: { id: "relative", index: 0 },
      description: `${ITERATION_SCOPE_DESCRIPTION}

Relative modifiers select scopes before or after the input target. Without \`"every"\`, plural forms produce one contiguous range; prefix them with \`"every"\` to produce separate targets instead.`,
      syntaxes: [
        {
          pattern: `${PREVIOUS} ${VAR_SCOPE}`,
          description: `Previous instance of ${VAR_SCOPE}.`,
          cheatsheet: `Previous instance of ${VAR_SCOPE}`
        },
        {
          pattern: `${VAR_ORDINAL} ${PREVIOUS} ${VAR_SCOPE}`,
          description: `${VAR_ORDINAL} instance of ${VAR_SCOPE} before target.`,
          cheatsheet: `${VAR_ORDINAL} instance of ${VAR_SCOPE} before target`
        },
        {
          pattern: `${NEXT$2} ${VAR_SCOPE}`,
          description: `Next instance of ${VAR_SCOPE}.`,
          cheatsheet: `Next instance of ${VAR_SCOPE}`
        },
        {
          pattern: `${VAR_ORDINAL} ${NEXT$2} ${VAR_SCOPE}`,
          description: `${VAR_ORDINAL} instance of ${VAR_SCOPE} after target.`,
          cheatsheet: `${VAR_ORDINAL} instance of ${VAR_SCOPE} after target`
        },
        {
          pattern: `${VAR_SCOPE} ${BACKWARD}`,
          description: `Single instance of ${VAR_SCOPE} including target, going backwards.`,
          cheatsheet: `Single instance of ${VAR_SCOPE} including target, going backwards`
        },
        {
          pattern: `${VAR_SCOPE} ${FORWARD}`,
          description: `Single instance of ${VAR_SCOPE} including target, going forwards.`,
          cheatsheet: `Single instance of ${VAR_SCOPE} including target, going forwards`
        },
        {
          pattern: `${VAR_NUMBER} ${VAR_SCOPE}s ${BACKWARD}`,
          description: `${VAR_NUMBER} instances of ${VAR_SCOPE} including target, going backwards, as contiguous range.`,
          cheatsheet: `${VAR_NUMBER} instances of ${VAR_SCOPE} including target, going backwards, as contiguous range`
        },
        {
          pattern: `${EVERY$1} ${VAR_NUMBER} ${VAR_SCOPE}s ${BACKWARD}`,
          description: `${VAR_NUMBER} instances of ${VAR_SCOPE} including target, going backwards, as individual targets.`,
          cheatsheet: `${VAR_NUMBER} instances of ${VAR_SCOPE} including target, going backwards, as individual targets`
        },
        {
          pattern: `${VAR_NUMBER} ${VAR_SCOPE}s`,
          description: `${VAR_NUMBER} instances of ${VAR_SCOPE} including target, going forwards, as contiguous range.`,
          cheatsheet: `${VAR_NUMBER} instances of ${VAR_SCOPE} including target, going forwards, as contiguous range`
        },
        {
          pattern: `${EVERY$1} ${VAR_NUMBER} ${VAR_SCOPE}s`,
          description: `${VAR_NUMBER} instances of ${VAR_SCOPE} including target, going forwards, as individual targets.`,
          cheatsheet: `${VAR_NUMBER} instances of ${VAR_SCOPE} including target, going forwards, as individual targets`
        },
        {
          pattern: `${PREVIOUS} ${VAR_NUMBER} ${VAR_SCOPE}s`,
          description: `Previous ${VAR_NUMBER} instances of ${VAR_SCOPE}, as contiguous range.`,
          cheatsheet: `Previous ${VAR_NUMBER} instances of ${VAR_SCOPE}, as contiguous range`
        },
        {
          pattern: `${EVERY$1} ${PREVIOUS} ${VAR_NUMBER} ${VAR_SCOPE}s`,
          description: `Previous ${VAR_NUMBER} instances of ${VAR_SCOPE}, as individual targets.`,
          cheatsheet: `Previous ${VAR_NUMBER} instances of ${VAR_SCOPE}, as individual targets`
        },
        {
          pattern: `${NEXT$2} ${VAR_NUMBER} ${VAR_SCOPE}s`,
          description: `Next ${VAR_NUMBER} instances of ${VAR_SCOPE}, as contiguous range.`,
          cheatsheet: `Next ${VAR_NUMBER} instances of ${VAR_SCOPE}, as contiguous range`
        },
        {
          pattern: `${EVERY$1} ${NEXT$2} ${VAR_NUMBER} ${VAR_SCOPE}s`,
          description: `Next ${VAR_NUMBER} instances of ${VAR_SCOPE}, as individual targets.`,
          cheatsheet: `Next ${VAR_NUMBER} instances of ${VAR_SCOPE}, as individual targets`
        }
      ],
      examples: [
        {
          command: `${SET_SELECTION} ${PREVIOUS} ${STATEMENT} ${TARGET}`,
          description: `Selects the previous statement before the statement containing the ${TARGET_DESC}.`
        },
        {
          command: `${SET_SELECTION} ${THIRD} ${PREVIOUS} ${STATEMENT} ${TARGET}`,
          description: `Selects the third statement before the statement containing the ${TARGET_DESC}.`
        },
        {
          command: `${SET_SELECTION} ${NEXT$2} ${STATEMENT} ${TARGET}`,
          description: `Selects the next statement after the statement containing the ${TARGET_DESC}.`
        },
        {
          command: `${SET_SELECTION} ${THIRD} ${NEXT$2} ${STATEMENT} ${TARGET}`,
          description: `Selects the third statement after the statement containing the ${TARGET_DESC}.`
        },
        {
          command: `${SET_SELECTION} ${STATEMENT} ${BACKWARD} ${TARGET}`,
          description: `Selects the statement containing the ${TARGET_DESC}, searching backward.`
        },
        {
          command: `${SET_SELECTION} ${STATEMENT} ${FORWARD} ${TARGET}`,
          description: `Selects the statement containing the ${TARGET_DESC}, searching forward.`
        },
        {
          command: `${SET_SELECTION} ${THREE} ${STATEMENT}s ${BACKWARD} ${TARGET}`,
          description: `Selects three statements, including the statement containing the ${TARGET_DESC}, searching backward, as a contiguous range.`
        },
        {
          command: `${SET_SELECTION} ${EVERY$1} ${THREE} ${STATEMENT}s ${BACKWARD} ${TARGET}`,
          description: `Selects three statements, including the statement containing the ${TARGET_DESC}, searching backward, as individual targets.`
        },
        {
          command: `${SET_SELECTION} ${THREE} ${STATEMENT}s ${TARGET}`,
          description: `Selects three statements, including the statement containing the ${TARGET_DESC}, searching forward, as a contiguous range.`
        },
        {
          command: `${SET_SELECTION} ${EVERY$1} ${THREE} ${STATEMENT}s ${TARGET}`,
          description: `Selects three statements, including the statement containing the ${TARGET_DESC}, searching forward, as individual targets.`
        },
        {
          command: `${SET_SELECTION} ${PREVIOUS} ${THREE} ${STATEMENT}s ${TARGET}`,
          description: `Selects the previous three statements before the statement containing the ${TARGET_DESC} as a contiguous range.`
        },
        {
          command: `${SET_SELECTION} ${EVERY$1} ${PREVIOUS} ${THREE} ${STATEMENT}s ${TARGET}`,
          description: `Selects the previous three statements before the statement containing the ${TARGET_DESC} as individual targets.`
        },
        {
          command: `${SET_SELECTION} ${NEXT$2} ${THREE} ${STATEMENT}s ${TARGET}`,
          description: `Selects the next three statements after the statement containing the ${TARGET_DESC} as a contiguous range.`
        },
        {
          command: `${SET_SELECTION} ${EVERY$1} ${NEXT$2} ${THREE} ${STATEMENT}s ${TARGET}`,
          description: `Selects the next three statements after the statement containing the ${TARGET_DESC} as individual targets.`
        }
      ]
    },
    // Group: delimiters
    interiorOnly: {
      name: "Interior only",
      defaultSpokenForm: "inside",
      group: { id: "delimiters", index: 0 },
      syntaxes: [
        {
          pattern: DEFAULT_PATTERN$2,
          description: "Interior only.",
          cheatsheet: "Interior only"
        }
      ],
      examples: [
        {
          command: `${SET_SELECTION} ${VAR_SPOKEN_FORM} ${PARENTHESES} ${TARGET}`,
          description: `Selects the contents of the parentheses containing the ${TARGET_DESC}, excluding the parentheses.`
        }
      ]
    },
    excludeInterior: {
      name: "Exclude interior",
      defaultSpokenForm: "bounds",
      group: { id: "delimiters", index: 1 },
      syntaxes: [
        {
          pattern: DEFAULT_PATTERN$2,
          description: "Bounding paired delimiters.",
          cheatsheet: "Bounding paired delimiters"
        }
      ],
      examples: [
        {
          command: `${SET_SELECTION} ${VAR_SPOKEN_FORM} ${PARENTHESES} ${TARGET}`,
          description: `Selects only the parentheses containing the ${TARGET_DESC}.`
        },
        {
          command: `${REMOVE} ${VAR_SPOKEN_FORM} ${TARGET}`,
          description: `Removes the boundaries containing the ${TARGET_DESC}.`
        }
      ]
    },
    leading: {
      name: "Leading",
      defaultSpokenForm: "leading",
      group: { id: "delimiters", index: 2 },
      syntaxes: [
        {
          pattern: DEFAULT_PATTERN$2,
          description: "Leading delimiter range.",
          cheatsheet: "Leading delimiter range"
        }
      ],
      examples: [
        {
          command: `${SET_SELECTION} ${VAR_SPOKEN_FORM} ${ITEM$1} ${TARGET}`,
          description: `Selects the leading delimiter of the item containing the ${TARGET_DESC}.`
        }
      ]
    },
    trailing: {
      name: "Trailing",
      defaultSpokenForm: "trailing",
      group: { id: "delimiters", index: 3 },
      syntaxes: [
        {
          pattern: DEFAULT_PATTERN$2,
          description: "Trailing delimiter range.",
          cheatsheet: "Trailing delimiter range"
        }
      ],
      examples: [
        {
          command: `${SET_SELECTION} ${VAR_SPOKEN_FORM} ${ITEM$1} ${TARGET}`,
          description: `Selects the trailing delimiter of the item containing the ${TARGET_DESC}.`
        }
      ]
    },
    // Group: range
    extendThroughStartOf: {
      name: "Extend through start of",
      defaultSpokenForm: "head",
      group: { id: "range", index: 0 },
      description: 'Extends a target through the start of its line. Inside a surrounding pair, it stops at the start of the pair\'s interior; use an explicit scope such as `"head line"` to override that boundary.',
      syntaxes: [
        {
          pattern: DEFAULT_PATTERN$2,
          description: "Extend through start of line/pair.",
          cheatsheet: "Extend through start of line/pair"
        },
        {
          pattern: `${VAR_SPOKEN_FORM} ${VAR_MODIFIER}`,
          description: `Extend through start of ${VAR_MODIFIER}.`,
          cheatsheet: `Extend through start of ${VAR_MODIFIER}`
        }
      ],
      examples: [
        {
          command: `${SET_SELECTION} ${VAR_SPOKEN_FORM} ${TARGET}`,
          description: `Selects from the ${TARGET_DESC} through the start of its line or surrounding pair.`
        },
        {
          command: `${SET_SELECTION} ${VAR_SPOKEN_FORM} ${STATEMENT} ${TARGET}`,
          description: `Selects from the ${TARGET_DESC} through the start of its containing statement.`
        }
      ]
    },
    extendThroughEndOf: {
      name: "Extend through end of",
      defaultSpokenForm: "tail",
      group: { id: "range", index: 1 },
      description: 'Extends a target through the end of its line. Inside a surrounding pair, it stops at the end of the pair\'s interior; use an explicit scope such as `"tail line"` to override that boundary.',
      syntaxes: [
        {
          pattern: DEFAULT_PATTERN$2,
          description: "Extend through end of line/pair.",
          cheatsheet: "Extend through end of line/pair"
        },
        {
          pattern: `${VAR_SPOKEN_FORM} ${VAR_MODIFIER}`,
          description: `Extend through end of ${VAR_MODIFIER}.`,
          cheatsheet: `Extend through end of ${VAR_MODIFIER}`
        }
      ],
      examples: [
        {
          command: `${SET_SELECTION} ${VAR_SPOKEN_FORM} ${TARGET}`,
          description: `Selects from the ${TARGET_DESC} through the end of its line or surrounding pair.`
        },
        {
          command: `${SET_SELECTION} ${VAR_SPOKEN_FORM} ${STATEMENT} ${TARGET}`,
          description: `Selects from the ${TARGET_DESC} through the end of its containing statement.`
        }
      ]
    },
    // Group: position
    startOf: {
      name: "Start of",
      defaultSpokenForm: "start of",
      group: { id: "position", index: 0 },
      syntaxes: [
        {
          pattern: DEFAULT_PATTERN$2,
          description: "Empty position at start of target.",
          cheatsheet: "Empty position at start of target"
        }
      ],
      examples: [
        {
          command: `${SET_SELECTION} ${VAR_SPOKEN_FORM} ${TARGET}`,
          description: `Places the cursor at the start of the ${TARGET_DESC}.`
        }
      ]
    },
    endOf: {
      name: "End of",
      defaultSpokenForm: "end of",
      group: { id: "position", index: 1 },
      syntaxes: [
        {
          pattern: DEFAULT_PATTERN$2,
          description: "Empty position at end of target.",
          cheatsheet: "Empty position at end of target"
        }
      ],
      examples: [
        {
          command: `${SET_SELECTION} ${VAR_SPOKEN_FORM} ${TARGET}`,
          description: `Places the cursor at the end of the ${TARGET_DESC}.`
        }
      ]
    },
    // Group: filters
    visible: {
      name: "Visible",
      defaultSpokenForm: "visible",
      group: { id: "filters", index: 0 },
      description: 'Limits a target to content currently visible in the editor viewport, excluding folded regions and content scrolled off screen. This is especially useful with the `"from"` action when searching for instances.',
      syntaxes: [
        {
          pattern: DEFAULT_PATTERN$2,
          description: "Visible in viewport.",
          cheatsheet: "Visible in viewport"
        }
      ],
      examples: [
        {
          command: `${SET_SELECTION} ${VAR_SPOKEN_FORM}`,
          description: "Selects the content currently visible in the editor viewport."
        },
        {
          command: `${FROM} ${VAR_SPOKEN_FORM} ${SET_SELECTION} ${EVERY$1} ${INSTANCE$1} ${TARGET}`,
          description: `Selects the visible instances of the ${TARGET_DESC}, excluding matches that are folded or outside the viewport.`
        }
      ]
    },
    keepContentFilter: {
      name: "Keep content filter",
      defaultSpokenForm: "content",
      group: { id: "filters", index: 1 },
      syntaxes: [
        {
          pattern: DEFAULT_PATTERN$2,
          description: "Keep content filter.",
          cheatsheet: "Keep content filter"
        }
      ],
      examples: [
        {
          command: `${SET_SELECTION} ${VAR_SPOKEN_FORM}`,
          description: "Selects only the nonempty selections when there are multiple selections."
        }
      ]
    },
    keepEmptyFilter: {
      name: "Keep empty filter",
      defaultSpokenForm: "empty",
      group: { id: "filters", index: 2 },
      syntaxes: [
        {
          pattern: DEFAULT_PATTERN$2,
          description: "Keep empty filter.",
          cheatsheet: "Keep empty filter"
        }
      ],
      examples: [
        {
          command: `${SET_SELECTION} ${VAR_SPOKEN_FORM}`,
          description: "Selects only the empty selections when there are multiple selections."
        }
      ]
    },
    // Group: inference
    toRawSelection: {
      name: "Raw selection",
      defaultSpokenForm: "just",
      group: { id: "inference", index: 0 },
      description: 'Strips semantic information from a target and treats it as a raw range. Cursorless will not use the target\'s removal delimiters, insertion delimiters, or scope type. This means deletion leaves adjacent whitespace and line endings untouched, insertion adds no automatic separator, and instance matching is not restricted to targets of the original scope type. When a raw target is the destination of a `"bring"` command, it inherits insertion delimiters from the source.',
      syntaxes: [
        {
          pattern: DEFAULT_PATTERN$2,
          description: "No inference.",
          cheatsheet: "No inference"
        }
      ],
      examples: [
        {
          command: `${REMOVE} ${VAR_SPOKEN_FORM} ${TARGET}`,
          description: `Deletes only the ${TARGET_DESC}, leaving adjacent whitespace unchanged.`
        },
        {
          command: `${REMOVE} ${VAR_SPOKEN_FORM} ${LINE}`,
          description: "Deletes only the line content, leaving its line ending and therefore a blank line."
        },
        {
          command: `${PASTE} ${AFTER$1} ${VAR_SPOKEN_FORM} ${TARGET}`,
          description: `Pastes directly after the ${TARGET_DESC} without inserting a separator.`
        },
        {
          command: `${SET_SELECTION} ${EVERY$1} ${INSTANCE$1} ${VAR_SPOKEN_FORM} ${TARGET}`,
          description: `Selects every matching text occurrence of the ${TARGET_DESC}, including occurrences that are not full tokens.`
        }
      ]
    },
    inferPreviousMark: {
      name: "Infer previous mark",
      defaultSpokenForm: "its",
      group: { id: "inference", index: 1 },
      description: 'Within a compound target, applies the following modifier to the previously mentioned mark. Without `"its"`, an implicit target such as `"line"` is resolved relative to the current selection instead.',
      syntaxes: [
        {
          pattern: DEFAULT_PATTERN$2,
          description: "Infer previous mark.",
          cheatsheet: "Infer previous mark"
        }
      ],
      examples: [
        {
          command: `${SET_SELECTION} ${TARGET} ${EXTEND_THROUGH_END_OF} ${VAR_SPOKEN_FORM} ${LINE}`,
          description: `Selects from the ${TARGET_DESC} through the end of the line containing that token.`
        },
        {
          command: `${BRING} ${TARGET} ${TO$1} ${VAR_SPOKEN_FORM} ${LINE}`,
          description: `Replaces the line containing the ${TARGET_DESC} with that token.`
        },
        {
          command: `${BRING} ${TARGET} ${TO$1} ${VAR_SPOKEN_FORM} ${VALUE$1}`,
          description: `Replaces the value containing the ${TARGET_DESC} with that token.`
        }
      ]
    },
    // Group: private
    preferredScope: {
      name: "Preferred scope",
      visibility: "private",
      group: { id: "private", index: 0 },
      syntaxes: [],
      examples: []
    },
    modifyIfUntyped: {
      name: "Modify if untyped",
      visibility: "private",
      group: { id: "private", index: 1 },
      syntaxes: [],
      examples: []
    },
    fallback: {
      name: "Fallback",
      visibility: "private",
      group: { id: "private", index: 2 },
      syntaxes: [],
      examples: []
    },
    range: {
      name: "Range",
      visibility: "private",
      group: { id: "private", index: 3 },
      syntaxes: [],
      examples: []
    }
  };
  const simpleScopeTypeTypes = [
    "argumentOrParameter",
    "argumentList",
    "anonymousFunction",
    "attribute",
    "branch",
    "class",
    "className",
    "collectionItem",
    "collectionKey",
    "comment",
    "private.fieldAccess",
    "functionCall",
    "functionCallee",
    "functionName",
    "ifStatement",
    "instance",
    "list",
    "map",
    "name",
    "namedFunction",
    "regularExpression",
    "statement",
    "string",
    "type",
    "value",
    "condition",
    "section",
    "sectionLevelOne",
    "sectionLevelTwo",
    "sectionLevelThree",
    "sectionLevelFour",
    "sectionLevelFive",
    "sectionLevelSix",
    "selector",
    "unit",
    "xmlBothTags",
    "xmlElement",
    "xmlEndTag",
    "xmlStartTag",
    // Latex scope types
    "part",
    "chapter",
    "subSection",
    "subSubSection",
    "namedParagraph",
    "subParagraph",
    "environment",
    // Text based scopes
    "character",
    "word",
    "token",
    "identifier",
    "line",
    "fullLine",
    "sentence",
    "paragraph",
    "boundedParagraph",
    "document",
    "nonWhitespaceSequence",
    "boundedNonWhitespaceSequence",
    "url",
    "notebookCell",
    // Talon
    "command",
    // Private scope types
    "textFragment",
    "disqualifyDelimiter",
    "pairDelimiter",
    "interior"
  ];
  new Set(simpleScopeTypeTypes);
  const connectiveDefaultSpokenForms = {
    rangeInclusive: "past",
    swapConnective: "with",
    verticalRange: "slice",
    at: "at",
    on: "on"
  };
  const insertionModeDefaultSpokenForms = {
    to: "to",
    after: "after"
  };
  const DEFAULT_PATTERN$1 = VAR_SPOKEN_FORM;
  const AIR = graphemeDefaultSpokenForms.a;
  const DOLLAR = graphemeDefaultSpokenForms["$"];
  const PARENTHESIS = pairedDelimiterReferences.parentheses.defaultSpokenForm;
  const NEXT$1 = modifierExtraReferences.next.defaultSpokenForm;
  const FIRST = modifierExtraReferences.first.defaultSpokenForm;
  const LAST = modifierExtraReferences.last.defaultSpokenForm;
  const PAST = connectiveDefaultSpokenForms.rangeInclusive;
  const SECOND = ordinalDefaultSpokenForms[2];
  const FOURTH = ordinalDefaultSpokenForms[4];
  const scopeReferences = {
    // Group: text
    character: {
      name: "Character",
      group: { id: "text", index: 0 },
      defaultSpokenForm: "char",
      isLanguageSpecific: false,
      syntaxes: [
        {
          pattern: DEFAULT_PATTERN$1,
          description: "Single character within a token.",
          cheatsheet: "Character"
        }
      ],
      examples: [
        {
          command: `${SET_SELECTION} ${FIRST} ${VAR_SPOKEN_FORM} ${TARGET}`,
          description: `Selects the first character in the ${TARGET_DESC}.`
        }
      ]
    },
    word: {
      name: "Sub token word",
      group: { id: "text", index: 1 },
      defaultSpokenForm: "sub",
      legacySpokenForms: ["word"],
      isLanguageSpecific: false,
      description: "Selects an individual word-like component within a camelCase, snake_case, or similarly structured token. It can be combined with ordinal and range modifiers to select one or more components.",
      syntaxes: [
        {
          pattern: DEFAULT_PATTERN$1,
          description: "Word-like component within a token, such as part of camelCase or snake_case.",
          cheatsheet: "Sub token word"
        }
      ],
      examples: [
        {
          command: `${SET_SELECTION} ${FIRST} ${VAR_SPOKEN_FORM} ${TARGET}`,
          description: `Selects the first sub token word in the ${TARGET_DESC}.`
        },
        {
          command: `${SET_SELECTION} ${SECOND} ${PAST} ${FOURTH} ${VAR_SPOKEN_FORM} ${TARGET}`,
          description: `Selects the second through fourth sub token words in the ${TARGET_DESC}.`
        }
      ]
    },
    token: {
      name: "Token",
      group: { id: "text", index: 2 },
      defaultSpokenForm: "token",
      isLanguageSpecific: false,
      description: "Expands the input to the nearest containing token. Without an explicit mark, it uses the token adjacent to the cursor or containing the current selection.",
      syntaxes: [
        {
          pattern: DEFAULT_PATTERN$1,
          description: "Token such as a word, number, or operator.",
          cheatsheet: "Token"
        }
      ],
      examples: [
        {
          command: `${SET_SELECTION} ${VAR_SPOKEN_FORM} ${TARGET}`,
          description: `Selects the ${TARGET_DESC}.`
        }
      ]
    },
    identifier: {
      name: "Identifier",
      group: { id: "text", index: 3 },
      defaultSpokenForm: "identifier",
      isLanguageSpecific: false,
      description: `Like a token, but limited to text that can act as an identifier, such as \`foo\`, \`fooBar\`, or \`foo_bar\`; operators such as \`.\`, \`=\`, and \`+=\` are excluded. This scope is useful with ordinals such as \`${LAST} identifier\`.`,
      syntaxes: [
        {
          pattern: DEFAULT_PATTERN$1,
          description: "Identifier-style sequence, such as camelCase, snake_case, or kebab-case.",
          cheatsheet: "Identifier"
        }
      ],
      examples: [
        {
          command: `${SET_SELECTION} ${VAR_SPOKEN_FORM} ${TARGET}`,
          description: `Selects the identifier containing the ${TARGET_DESC}.`
        }
      ]
    },
    sentence: {
      name: "Sentence",
      group: { id: "text", index: 4 },
      defaultSpokenForm: "sentence",
      isLanguageSpecific: false,
      syntaxes: [
        {
          pattern: DEFAULT_PATTERN$1,
          description: "Text ending at sentence punctuation or a paragraph boundary.",
          cheatsheet: "Sentence"
        }
      ],
      examples: [
        {
          command: `${SET_SELECTION} ${VAR_SPOKEN_FORM} ${TARGET}`,
          description: `Selects the sentence containing the ${TARGET_DESC}.`
        }
      ]
    },
    line: {
      name: "Line",
      group: { id: "text", index: 5 },
      defaultSpokenForm: LINE,
      isLanguageSpecific: false,
      syntaxes: [
        {
          pattern: DEFAULT_PATTERN$1,
          description: "Line, excluding indentation.",
          cheatsheet: "Line"
        }
      ],
      examples: [
        {
          command: `${SET_SELECTION} ${VAR_SPOKEN_FORM} ${TARGET}`,
          description: `Selects the line containing the ${TARGET_DESC}.`
        }
      ]
    },
    fullLine: {
      name: "Full line",
      group: { id: "text", index: 6 },
      defaultSpokenForm: "full line",
      isLanguageSpecific: false,
      syntaxes: [
        {
          pattern: DEFAULT_PATTERN$1,
          description: "Full line, including indentation.",
          cheatsheet: "Full line"
        }
      ],
      examples: [
        {
          command: `${SET_SELECTION} ${VAR_SPOKEN_FORM} ${TARGET}`,
          description: `Selects the full line containing the ${TARGET_DESC}.`
        }
      ]
    },
    paragraph: {
      name: "Paragraph",
      group: { id: "text", index: 7 },
      defaultSpokenForm: "block",
      isLanguageSpecific: false,
      description: "Expands above and below the input through contiguous nonempty lines, stopping at empty lines.",
      syntaxes: [
        {
          pattern: DEFAULT_PATTERN$1,
          description: "Paragraph, contiguous non-empty lines around the target.",
          cheatsheet: "Paragraph"
        }
      ],
      examples: [
        {
          command: `${SET_SELECTION} ${VAR_SPOKEN_FORM} ${TARGET}`,
          description: `Selects the paragraph containing the ${TARGET_DESC}.`
        }
      ]
    },
    boundedParagraph: {
      name: "Bounded paragraph",
      group: { id: "text", index: 8 },
      defaultSpokenForm: "short block",
      isLanguageSpecific: false,
      description: 'Like `"block"`, but also stops at the boundary of a surrounding delimiter pair, so the selection does not escape the pair containing the input target.',
      syntaxes: [
        {
          pattern: DEFAULT_PATTERN$1,
          description: "Paragraph bounded by surrounding pair delimiters.",
          cheatsheet: "Paragraph bounded by surrounding pair delimiters"
        }
      ],
      examples: [
        {
          command: `${SET_SELECTION} ${VAR_SPOKEN_FORM} ${TARGET}`,
          description: `Selects the bounded paragraph containing the ${TARGET_DESC}.`
        }
      ]
    },
    document: {
      name: "Document",
      group: { id: "text", index: 9 },
      defaultSpokenForm: "file",
      isLanguageSpecific: false,
      description: "The entire document, from the first to the last character.",
      syntaxes: [
        {
          pattern: DEFAULT_PATTERN$1,
          description: "Entire document.",
          cheatsheet: "Document"
        }
      ],
      examples: [
        {
          command: `${SET_SELECTION} ${VAR_SPOKEN_FORM} ${TARGET}`,
          description: `Selects the document containing the ${TARGET_DESC}.`
        }
      ]
    },
    nonWhitespaceSequence: {
      name: "Non-whitespace sequence",
      group: { id: "text", index: 10 },
      defaultSpokenForm: "paint",
      isLanguageSpecific: false,
      description: "Expands forward and backward from the input through adjacent non-whitespace characters.",
      syntaxes: [
        {
          pattern: DEFAULT_PATTERN$1,
          description: "Non-whitespace sequence.",
          cheatsheet: "Non-whitespace sequence"
        }
      ],
      examples: [
        {
          command: `${SET_SELECTION} ${VAR_SPOKEN_FORM} ${TARGET}`,
          description: `Selects the non-whitespace sequence containing the ${TARGET_DESC}.`
        }
      ]
    },
    boundedNonWhitespaceSequence: {
      name: "Bounded non-whitespace sequence",
      group: { id: "text", index: 11 },
      defaultSpokenForm: "short paint",
      isLanguageSpecific: false,
      description: 'Like `"paint"`, but expansion also stops at a delimiter pair that surrounds the input target. Delimiter pairs that do not surround the original target do not stop expansion.',
      syntaxes: [
        {
          pattern: DEFAULT_PATTERN$1,
          description: "Non-whitespace sequence bounded by surrounding pair delimiters.",
          cheatsheet: "Non-whitespace sequence bounded by surrounding pair delimiters"
        }
      ],
      examples: [
        {
          command: `${SET_SELECTION} ${VAR_SPOKEN_FORM} ${TARGET}`,
          description: `Selects the bounded non-whitespace sequence containing the ${TARGET_DESC}.`
        }
      ]
    },
    url: {
      name: "URL",
      group: { id: "text", index: 12 },
      defaultSpokenForm: "link",
      isLanguageSpecific: false,
      syntaxes: [
        {
          pattern: DEFAULT_PATTERN$1,
          description: "URL / Web address.",
          cheatsheet: "URL"
        }
      ],
      examples: [
        {
          command: `${SET_SELECTION} ${VAR_SPOKEN_FORM} ${TARGET}`,
          description: `Selects the url containing the ${TARGET_DESC}.`
        }
      ]
    },
    surroundingPair: {
      name: "Surrounding pair",
      group: { id: "text", index: 13 },
      isLanguageSpecific: false,
      description: `Expands the input to the nearest containing [paired delimiters](../paired-delimiters.md) and their contents. Use the [interior-only](../modifiers/interiorOnly.mdx) or [exclude-interior](../modifiers/excludeInterior.mdx) modifiers to select only the contents or only the delimiters.

When an opening and closing delimiter use the same character and no parse-tree information is available, Cursorless treats the first occurrence on each line as an opening delimiter and alternates subsequent occurrences between closing and opening delimiters.`,
      syntaxes: [
        {
          pattern: VAR_PAIR,
          description: "Surrounding matching delimiter pair and its contents.",
          cheatsheet: "Surrounding pair"
        }
      ],
      examples: [
        {
          command: `${SET_SELECTION} ${PARENTHESIS} ${TARGET}`,
          description: `Selects the parentheses containing the ${TARGET_DESC}.`
        }
      ]
    },
    glyph: {
      name: "Glyph",
      group: { id: "text", index: 14 },
      defaultSpokenForm: "glyph",
      isLanguageSpecific: false,
      syntaxes: [
        {
          pattern: `${VAR_SPOKEN_FORM} ${VAR_CHARACTER}`,
          description: `Instance of single character ${VAR_CHARACTER}.`,
          cheatsheet: `Instance of single character ${VAR_CHARACTER}`
        }
      ],
      examples: [
        {
          command: `${SET_SELECTION} ${NEXT$1} ${VAR_SPOKEN_FORM} ${AIR}`,
          description: `Selects the next \`a\`.`
        },
        {
          command: `${SET_SELECTION} ${EVERY$1} ${VAR_SPOKEN_FORM} ${DOLLAR}`,
          description: `Selects every \`$\`.`
        }
      ]
    },
    // Group: documentHierarchy
    part: {
      name: "Part",
      group: { id: "documentHierarchy", index: 0 },
      defaultSpokenForm: "part",
      isLanguageSpecific: true,
      defaultInsertionDelimiter: "\n\n",
      syntaxes: [
        {
          pattern: DEFAULT_PATTERN$1,
          description: "Document part and its contents.",
          cheatsheet: "Part"
        }
      ],
      examples: [
        {
          command: `${SET_SELECTION} ${VAR_SPOKEN_FORM} ${TARGET}`,
          description: `Selects the part containing the ${TARGET_DESC}.`
        }
      ]
    },
    chapter: {
      name: "Chapter",
      group: { id: "documentHierarchy", index: 1 },
      defaultSpokenForm: "chapter",
      isLanguageSpecific: true,
      defaultInsertionDelimiter: "\n\n",
      syntaxes: [
        {
          pattern: DEFAULT_PATTERN$1,
          description: "Document chapter and its contents.",
          cheatsheet: "Chapter"
        }
      ],
      examples: [
        {
          command: `${SET_SELECTION} ${VAR_SPOKEN_FORM} ${TARGET}`,
          description: `Selects the chapter containing the ${TARGET_DESC}.`
        }
      ]
    },
    subSection: {
      name: "Subsection",
      group: { id: "documentHierarchy", index: 2 },
      defaultSpokenForm: "subsection",
      isLanguageSpecific: true,
      defaultInsertionDelimiter: "\n\n",
      syntaxes: [
        {
          pattern: DEFAULT_PATTERN$1,
          description: "Document subsection and its contents.",
          cheatsheet: "Subsection"
        }
      ],
      examples: [
        {
          command: `${SET_SELECTION} ${VAR_SPOKEN_FORM} ${TARGET}`,
          description: `Selects the subsection containing the ${TARGET_DESC}.`
        }
      ]
    },
    subSubSection: {
      name: "Subsubsection",
      group: { id: "documentHierarchy", index: 3 },
      defaultSpokenForm: "subsubsection",
      isLanguageSpecific: true,
      defaultInsertionDelimiter: "\n\n",
      syntaxes: [
        {
          pattern: DEFAULT_PATTERN$1,
          description: "Document subsubsection and its contents.",
          cheatsheet: "Subsubsection"
        }
      ],
      examples: [
        {
          command: `${SET_SELECTION} ${VAR_SPOKEN_FORM} ${TARGET}`,
          description: `Selects the subsubsection containing the ${TARGET_DESC}.`
        }
      ]
    },
    namedParagraph: {
      name: "Named paragraph",
      group: { id: "documentHierarchy", index: 4 },
      defaultSpokenForm: "paragraph",
      isLanguageSpecific: true,
      defaultInsertionDelimiter: "\n\n",
      syntaxes: [
        {
          pattern: DEFAULT_PATTERN$1,
          description: "Named document paragraph and its contents.",
          cheatsheet: "Named paragraph"
        }
      ],
      examples: [
        {
          command: `${SET_SELECTION} ${VAR_SPOKEN_FORM} ${TARGET}`,
          description: `Selects the named paragraph containing the ${TARGET_DESC}.`
        }
      ]
    },
    subParagraph: {
      name: "Subparagraph",
      group: { id: "documentHierarchy", index: 5 },
      defaultSpokenForm: "subparagraph",
      isLanguageSpecific: true,
      defaultInsertionDelimiter: "\n\n",
      syntaxes: [
        {
          pattern: DEFAULT_PATTERN$1,
          description: "Document subparagraph and its contents.",
          cheatsheet: "Subparagraph"
        }
      ],
      examples: [
        {
          command: `${SET_SELECTION} ${VAR_SPOKEN_FORM} ${TARGET}`,
          description: `Selects the subparagraph containing the ${TARGET_DESC}.`
        }
      ]
    },
    environment: {
      name: "Environment",
      group: { id: "documentHierarchy", index: 6 },
      defaultSpokenForm: "environment",
      isLanguageSpecific: true,
      defaultInsertionDelimiter: "\n",
      syntaxes: [
        {
          pattern: DEFAULT_PATTERN$1,
          description: "Named document environment and its contents.",
          cheatsheet: "Environment"
        }
      ],
      examples: [
        {
          command: `${SET_SELECTION} ${VAR_SPOKEN_FORM} ${TARGET}`,
          description: `Selects the environment containing the ${TARGET_DESC}.`
        }
      ]
    },
    // Group: collections
    list: {
      name: "List",
      group: { id: "collections", index: 0 },
      defaultSpokenForm: "list",
      isLanguageSpecific: true,
      syntaxes: [
        {
          pattern: DEFAULT_PATTERN$1,
          description: "List or array.",
          cheatsheet: "List"
        }
      ],
      examples: [
        {
          command: `${SET_SELECTION} ${VAR_SPOKEN_FORM} ${TARGET}`,
          description: `Selects the list containing the ${TARGET_DESC}.`
        }
      ]
    },
    map: {
      name: "Map",
      group: { id: "collections", index: 1 },
      defaultSpokenForm: "map",
      isLanguageSpecific: true,
      syntaxes: [
        {
          pattern: DEFAULT_PATTERN$1,
          description: "Map, object, or dictionary.",
          cheatsheet: "Map"
        }
      ],
      examples: [
        {
          command: `${SET_SELECTION} ${VAR_SPOKEN_FORM} ${TARGET}`,
          description: `Selects the map containing the ${TARGET_DESC}.`
        }
      ]
    },
    collectionItem: {
      name: "Collection item",
      group: { id: "collections", index: 2 },
      defaultSpokenForm: ITEM$1,
      isLanguageSpecific: true,
      defaultInsertionDelimiter: "\n",
      syntaxes: [
        {
          pattern: DEFAULT_PATTERN$1,
          description: "Entry in a list, map, object, or similar collection.",
          cheatsheet: "Collection item"
        }
      ],
      examples: [
        {
          command: `${SET_SELECTION} ${VAR_SPOKEN_FORM} ${TARGET}`,
          description: `Selects the collection item containing the ${TARGET_DESC}.`
        }
      ]
    },
    collectionKey: {
      name: "Collection key",
      group: { id: "collections", index: 3 },
      defaultSpokenForm: "key",
      isLanguageSpecific: true,
      syntaxes: [
        {
          pattern: DEFAULT_PATTERN$1,
          description: "Key in a map, object, or dictionary.",
          cheatsheet: "Collection key"
        }
      ],
      examples: [
        {
          command: `${SET_SELECTION} ${VAR_SPOKEN_FORM} ${TARGET}`,
          description: `Selects the collection key containing the ${TARGET_DESC}.`
        }
      ]
    },
    interior: {
      name: "Interior",
      group: { id: "collections", index: 5 },
      defaultSpokenForm: "interior",
      // This is a psudo-scope and is intended only for documentation purposes.
      // The actual spoken form is for the interiorOnly modifier.
      visibility: "privateSpokenForm",
      isLanguageSpecific: true,
      syntaxes: [],
      examples: []
    },
    // Group: functions
    argumentOrParameter: {
      name: "Argument or parameter",
      group: { id: "functions", index: 0 },
      defaultSpokenForm: "arg",
      isLanguageSpecific: true,
      syntaxes: [
        {
          pattern: DEFAULT_PATTERN$1,
          description: "Function parameter or function-call argument.",
          cheatsheet: "Argument"
        }
      ],
      examples: [
        {
          command: `${SET_SELECTION} ${VAR_SPOKEN_FORM} ${TARGET}`,
          description: `Selects the argument or parameter containing the ${TARGET_DESC}.`
        }
      ]
    },
    argumentList: {
      name: "Argument list",
      group: { id: "functions", index: 1 },
      defaultSpokenForm: "arg list",
      isLanguageSpecific: true,
      syntaxes: [
        {
          pattern: DEFAULT_PATTERN$1,
          description: "Complete parameter or argument list.",
          cheatsheet: "Argument list"
        }
      ],
      examples: [
        {
          command: `${SET_SELECTION} ${VAR_SPOKEN_FORM} ${TARGET}`,
          description: `Selects the argument list containing the ${TARGET_DESC}.`
        }
      ]
    },
    anonymousFunction: {
      name: "Anonymous function",
      group: { id: "functions", index: 2 },
      defaultSpokenForm: "lambda",
      isLanguageSpecific: true,
      defaultInsertionDelimiter: "\n",
      syntaxes: [
        {
          pattern: DEFAULT_PATTERN$1,
          description: "Anonymous or lambda function.",
          cheatsheet: "Anonymous function"
        }
      ],
      examples: [
        {
          command: `${SET_SELECTION} ${VAR_SPOKEN_FORM} ${TARGET}`,
          description: `Selects the anonymous function containing the ${TARGET_DESC}.`
        }
      ]
    },
    namedFunction: {
      name: "Named function",
      group: { id: "functions", index: 3 },
      defaultSpokenForm: "funk",
      isLanguageSpecific: true,
      defaultInsertionDelimiter: "\n\n",
      syntaxes: [
        {
          pattern: DEFAULT_PATTERN$1,
          description: "Named function declaration.",
          cheatsheet: "Named function"
        }
      ],
      examples: [
        {
          command: `${SET_SELECTION} ${VAR_SPOKEN_FORM} ${TARGET}`,
          description: `Selects the named function containing the ${TARGET_DESC}.`
        }
      ]
    },
    functionName: {
      name: "Function name",
      group: { id: "functions", index: 4 },
      defaultSpokenForm: "funk name",
      isLanguageSpecific: true,
      isPseudoScope: true,
      syntaxes: [
        {
          pattern: DEFAULT_PATTERN$1,
          description: "Name in a function declaration.",
          cheatsheet: "Function name"
        }
      ],
      examples: [
        {
          command: `${SET_SELECTION} ${VAR_SPOKEN_FORM} ${TARGET}`,
          description: `Selects the function name containing the ${TARGET_DESC}.`
        }
      ]
    },
    functionCall: {
      name: "Function call",
      group: { id: "functions", index: 5 },
      defaultSpokenForm: "call",
      isLanguageSpecific: true,
      syntaxes: [
        {
          pattern: DEFAULT_PATTERN$1,
          description: "Function, method, or constructor call.",
          cheatsheet: "Function call"
        }
      ],
      examples: [
        {
          command: `${SET_SELECTION} ${VAR_SPOKEN_FORM} ${TARGET}`,
          description: `Selects the function call containing the ${TARGET_DESC}.`
        }
      ]
    },
    functionCallee: {
      name: "Function callee",
      group: { id: "functions", index: 6 },
      defaultSpokenForm: "callee",
      isLanguageSpecific: true,
      syntaxes: [
        {
          pattern: DEFAULT_PATTERN$1,
          description: "Expression invoked by a function call.",
          cheatsheet: "Function callee"
        }
      ],
      examples: [
        {
          command: `${SET_SELECTION} ${VAR_SPOKEN_FORM} ${TARGET}`,
          description: `Selects the function callee containing the ${TARGET_DESC}.`
        }
      ]
    },
    // Group: objects
    class: {
      name: "Class",
      group: { id: "objects", index: 0 },
      defaultSpokenForm: "class",
      isLanguageSpecific: true,
      defaultInsertionDelimiter: "\n\n",
      syntaxes: [
        {
          pattern: DEFAULT_PATTERN$1,
          description: "Class or struct declaration or definition.",
          cheatsheet: "Class"
        }
      ],
      examples: [
        {
          command: `${SET_SELECTION} ${VAR_SPOKEN_FORM} ${TARGET}`,
          description: `Selects the class containing the ${TARGET_DESC}.`
        }
      ]
    },
    className: {
      name: "Class name",
      group: { id: "objects", index: 1 },
      defaultSpokenForm: "class name",
      isLanguageSpecific: true,
      isPseudoScope: true,
      syntaxes: [
        {
          pattern: DEFAULT_PATTERN$1,
          description: "Name in a class or struct declaration.",
          cheatsheet: "Class name"
        }
      ],
      examples: [
        {
          command: `${SET_SELECTION} ${VAR_SPOKEN_FORM} ${TARGET}`,
          description: `Selects the class name containing the ${TARGET_DESC}.`
        }
      ]
    },
    instance: {
      name: "Instance",
      group: { id: "objects", index: 2 },
      defaultSpokenForm: "instance",
      isLanguageSpecific: true,
      isPseudoScope: true,
      description: `Searches for occurrences of the input target's text. Instance matching preserves the target's scope type, so an instance of a token only matches complete tokens rather than substrings within larger tokens; apply [\`"just"\`](../modifiers/toRawSelection.mdx) to match the raw text instead.

For a range target, the entire range becomes the search text. Without an explicit mark, Cursorless uses the token touching the cursor. Use [\`"from"\`](../actions/setInstanceReference.mdx) to restrict the search region or choose its starting point.`,
      syntaxes: [
        {
          pattern: DEFAULT_PATTERN$1,
          description: "Occurrence matching the current instance.",
          cheatsheet: "Instance"
        }
      ],
      examples: [
        {
          command: `${SET_SELECTION} ${EVERY$1} ${VAR_SPOKEN_FORM} ${TARGET}`,
          description: `Selects every instance of the ${TARGET_DESC}.`
        },
        {
          command: `${SET_SELECTION} ${EVERY$1} ${VAR_SPOKEN_FORM} ${TARGET} ${PAST} ${TARGET_2}`,
          description: `Selects every occurrence of the text spanning from the ${TARGET_DESC} through the ${TARGET_2_DESC}.`
        },
        {
          command: `${SET_SELECTION} ${NEXT$1} ${VAR_SPOKEN_FORM} ${TARGET}`,
          description: `Selects the next instance of the ${TARGET_DESC}.`
        },
        {
          command: `${SET_SELECTION} ${EVERY$1} ${VAR_SPOKEN_FORM}`,
          description: "Selects every instance of the token touching the cursor."
        }
      ]
    },
    name: {
      name: "Name",
      group: { id: "objects", index: 3 },
      defaultSpokenForm: "name",
      isLanguageSpecific: true,
      syntaxes: [
        {
          pattern: DEFAULT_PATTERN$1,
          description: "Name in a declaration, such as a variable or function name.",
          cheatsheet: "Name"
        }
      ],
      examples: [
        {
          command: `${SET_SELECTION} ${VAR_SPOKEN_FORM} ${TARGET}`,
          description: `Selects the name containing the ${TARGET_DESC}.`
        }
      ]
    },
    attribute: {
      name: "Attribute",
      group: { id: "objects", index: 4 },
      defaultSpokenForm: "attribute",
      isLanguageSpecific: true,
      syntaxes: [
        {
          pattern: DEFAULT_PATTERN$1,
          description: "Attribute, such as one on an HTML element.",
          cheatsheet: "Attribute"
        }
      ],
      examples: [
        {
          command: `${SET_SELECTION} ${VAR_SPOKEN_FORM} ${TARGET}`,
          description: `Selects the attribute containing the ${TARGET_DESC}.`
        }
      ]
    },
    type: {
      name: "Type",
      group: { id: "objects", index: 5 },
      defaultSpokenForm: "type",
      isLanguageSpecific: true,
      syntaxes: [
        {
          pattern: DEFAULT_PATTERN$1,
          description: "Type annotation or declaration.",
          cheatsheet: "Type"
        }
      ],
      examples: [
        {
          command: `${SET_SELECTION} ${VAR_SPOKEN_FORM} ${TARGET}`,
          description: `Selects the type containing the ${TARGET_DESC}.`
        }
      ]
    },
    value: {
      name: "Value",
      group: { id: "objects", index: 6 },
      defaultSpokenForm: "value",
      isLanguageSpecific: true,
      syntaxes: [
        {
          pattern: DEFAULT_PATTERN$1,
          description: "Value in an assignment, collection entry, return statement, or similar construct.",
          cheatsheet: "Value"
        }
      ],
      examples: [
        {
          command: `${SET_SELECTION} ${VAR_SPOKEN_FORM} ${TARGET}`,
          description: `Selects the value containing the ${TARGET_DESC}.`
        }
      ]
    },
    // Group: statements
    statement: {
      name: "Statement",
      group: { id: "statements", index: 0 },
      defaultSpokenForm: STATEMENT,
      isLanguageSpecific: true,
      defaultInsertionDelimiter: "\n",
      syntaxes: [
        {
          pattern: DEFAULT_PATTERN$1,
          description: "Complete statement, such as a variable declaration or expression statement.",
          cheatsheet: "Statement"
        }
      ],
      examples: [
        {
          command: `${SET_SELECTION} ${VAR_SPOKEN_FORM} ${TARGET}`,
          description: `Selects the statement containing the ${TARGET_DESC}.`
        }
      ]
    },
    branch: {
      name: "Branch",
      group: { id: "statements", index: 1 },
      defaultSpokenForm: "branch",
      isLanguageSpecific: true,
      defaultInsertionDelimiter: "\n",
      syntaxes: [
        {
          pattern: DEFAULT_PATTERN$1,
          description: "Branch of a control-flow construct, such as if, try, switch, or ternary.",
          cheatsheet: "Branch"
        }
      ],
      examples: [
        {
          command: `${SET_SELECTION} ${VAR_SPOKEN_FORM} ${TARGET}`,
          description: `Selects the branch containing the ${TARGET_DESC}.`
        }
      ]
    },
    ifStatement: {
      name: "If statement",
      group: { id: "statements", index: 2 },
      defaultSpokenForm: "if state",
      isLanguageSpecific: true,
      defaultInsertionDelimiter: "\n",
      syntaxes: [
        {
          pattern: DEFAULT_PATTERN$1,
          description: "Complete if statement.",
          cheatsheet: "If statement"
        }
      ],
      examples: [
        {
          command: `${SET_SELECTION} ${VAR_SPOKEN_FORM} ${TARGET}`,
          description: `Selects the if statement containing the ${TARGET_DESC}.`
        }
      ]
    },
    condition: {
      name: "Condition",
      group: { id: "statements", index: 3 },
      defaultSpokenForm: "condition",
      isLanguageSpecific: true,
      syntaxes: [
        {
          pattern: DEFAULT_PATTERN$1,
          description: "Condition of a conditional, loop, or similar construct.",
          cheatsheet: "Condition"
        }
      ],
      examples: [
        {
          command: `${SET_SELECTION} ${VAR_SPOKEN_FORM} ${TARGET}`,
          description: `Selects the condition containing the ${TARGET_DESC}.`
        }
      ]
    },
    comment: {
      name: "Comment",
      group: { id: "statements", index: 4 },
      defaultSpokenForm: "comment",
      isLanguageSpecific: true,
      defaultInsertionDelimiter: "\n",
      syntaxes: [
        {
          pattern: DEFAULT_PATTERN$1,
          description: "Line or block comment.",
          cheatsheet: "Comment"
        }
      ],
      examples: [
        {
          command: `${SET_SELECTION} ${VAR_SPOKEN_FORM} ${TARGET}`,
          description: `Selects the comment containing the ${TARGET_DESC}.`
        }
      ]
    },
    command: {
      name: "Command",
      group: { id: "statements", index: 5 },
      defaultSpokenForm: "command",
      isLanguageSpecific: true,
      syntaxes: [
        {
          pattern: DEFAULT_PATTERN$1,
          description: "Command, such as a Talon spoken command or shell command.",
          cheatsheet: "Command"
        }
      ],
      examples: [
        {
          command: `${SET_SELECTION} ${VAR_SPOKEN_FORM} ${TARGET}`,
          description: `Selects the command containing the ${TARGET_DESC}.`
        }
      ]
    },
    regularExpression: {
      name: "Regular expression",
      group: { id: "statements", index: 6 },
      defaultSpokenForm: "regex",
      isLanguageSpecific: true,
      syntaxes: [
        {
          pattern: DEFAULT_PATTERN$1,
          description: "Regular-expression literal.",
          cheatsheet: "Regular expression"
        }
      ],
      examples: [
        {
          command: `${SET_SELECTION} ${VAR_SPOKEN_FORM} ${TARGET}`,
          description: `Selects the regular expression containing the ${TARGET_DESC}.`
        }
      ]
    },
    // Group: markup
    xmlElement: {
      name: "XML element",
      group: { id: "markup", index: 0 },
      defaultSpokenForm: "element",
      isLanguageSpecific: true,
      defaultInsertionDelimiter: "\n",
      syntaxes: [
        {
          pattern: DEFAULT_PATTERN$1,
          description: "Complete XML, HTML, or JSX element, or a LaTeX environment.",
          cheatsheet: "XML element"
        }
      ],
      examples: [
        {
          command: `${SET_SELECTION} ${VAR_SPOKEN_FORM} ${TARGET}`,
          description: `Selects the XML element containing the ${TARGET_DESC}.`
        }
      ]
    },
    xmlStartTag: {
      name: "XML start tag",
      group: { id: "markup", index: 1 },
      defaultSpokenForm: "start tag",
      isLanguageSpecific: true,
      syntaxes: [
        {
          pattern: DEFAULT_PATTERN$1,
          description: "Opening XML, HTML, or JSX tag, or LaTeX `begin` command.",
          cheatsheet: "XML start tag"
        }
      ],
      examples: [
        {
          command: `${SET_SELECTION} ${VAR_SPOKEN_FORM} ${TARGET}`,
          description: `Selects the XML start tag containing the ${TARGET_DESC}.`
        }
      ]
    },
    xmlEndTag: {
      name: "XML end tag",
      group: { id: "markup", index: 2 },
      defaultSpokenForm: "end tag",
      isLanguageSpecific: true,
      syntaxes: [
        {
          pattern: DEFAULT_PATTERN$1,
          description: "Closing XML, HTML, or JSX tag, or LaTeX `end` command.",
          cheatsheet: "XML end tag"
        }
      ],
      examples: [
        {
          command: `${SET_SELECTION} ${VAR_SPOKEN_FORM} ${TARGET}`,
          description: `Selects the XML end tag containing the ${TARGET_DESC}.`
        }
      ]
    },
    xmlBothTags: {
      name: "XML both tags",
      group: { id: "markup", index: 3 },
      defaultSpokenForm: "tags",
      isLanguageSpecific: true,
      syntaxes: [
        {
          pattern: DEFAULT_PATTERN$1,
          description: "Opening and closing XML, HTML, or JSX tags, or LaTeX `begin` and `end` commands.",
          cheatsheet: "XML start and end tags"
        }
      ],
      examples: [
        {
          command: `${SET_SELECTION} ${VAR_SPOKEN_FORM} ${TARGET}`,
          description: `Selects both tags of the XML element containing the ${TARGET_DESC}.`
        }
      ]
    },
    selector: {
      name: "Selector",
      group: { id: "markup", index: 4 },
      defaultSpokenForm: "selector",
      isLanguageSpecific: true,
      syntaxes: [
        {
          pattern: DEFAULT_PATTERN$1,
          description: "CSS selector.",
          cheatsheet: "Selector"
        }
      ],
      examples: [
        {
          command: `${SET_SELECTION} ${VAR_SPOKEN_FORM} ${TARGET}`,
          description: `Selects the selector containing the ${TARGET_DESC}.`
        }
      ]
    },
    unit: {
      name: "Unit",
      group: { id: "markup", index: 5 },
      defaultSpokenForm: "unit",
      isLanguageSpecific: true,
      syntaxes: [
        {
          pattern: DEFAULT_PATTERN$1,
          description: "Unit suffix in a measurement, such as `px` in `100px`.",
          cheatsheet: "Unit"
        }
      ],
      examples: [
        {
          command: `${SET_SELECTION} ${VAR_SPOKEN_FORM} ${TARGET}`,
          description: `Selects the unit containing the ${TARGET_DESC}.`
        }
      ]
    },
    // Group: sections
    section: {
      name: "Section",
      group: { id: "sections", index: 0 },
      defaultSpokenForm: "section",
      isLanguageSpecific: true,
      defaultInsertionDelimiter: "\n\n",
      syntaxes: [
        {
          pattern: DEFAULT_PATTERN$1,
          description: "Heading and its content through the next heading of the same or higher level.",
          cheatsheet: "Section"
        }
      ],
      examples: [
        {
          command: `${SET_SELECTION} ${VAR_SPOKEN_FORM} ${TARGET}`,
          description: `Selects the section containing the ${TARGET_DESC}.`
        }
      ]
    },
    sectionLevelOne: {
      name: "Section level one",
      group: { id: "sections", index: 1 },
      defaultSpokenForm: "one section",
      visibility: "disabledByDefault",
      isLanguageSpecific: true,
      defaultInsertionDelimiter: "\n\n",
      syntaxes: [
        {
          pattern: DEFAULT_PATTERN$1,
          description: "Level-one heading and its content.",
          cheatsheet: "Section level one"
        }
      ],
      examples: [
        {
          command: `${SET_SELECTION} ${VAR_SPOKEN_FORM} ${TARGET}`,
          description: `Selects the section level one containing the ${TARGET_DESC}.`
        }
      ]
    },
    sectionLevelTwo: {
      name: "Section level two",
      group: { id: "sections", index: 2 },
      defaultSpokenForm: "two section",
      visibility: "disabledByDefault",
      isLanguageSpecific: true,
      defaultInsertionDelimiter: "\n\n",
      syntaxes: [
        {
          pattern: DEFAULT_PATTERN$1,
          description: "Level-two heading and its content.",
          cheatsheet: "Section level two"
        }
      ],
      examples: [
        {
          command: `${SET_SELECTION} ${VAR_SPOKEN_FORM} ${TARGET}`,
          description: `Selects the section level two containing the ${TARGET_DESC}.`
        }
      ]
    },
    sectionLevelThree: {
      name: "Section level three",
      group: { id: "sections", index: 3 },
      defaultSpokenForm: "three section",
      visibility: "disabledByDefault",
      isLanguageSpecific: true,
      defaultInsertionDelimiter: "\n\n",
      syntaxes: [
        {
          pattern: DEFAULT_PATTERN$1,
          description: "Level-three heading and its content.",
          cheatsheet: "Section level three"
        }
      ],
      examples: [
        {
          command: `${SET_SELECTION} ${VAR_SPOKEN_FORM} ${TARGET}`,
          description: `Selects the section level three containing the ${TARGET_DESC}.`
        }
      ]
    },
    sectionLevelFour: {
      name: "Section level four",
      group: { id: "sections", index: 4 },
      defaultSpokenForm: "four section",
      visibility: "disabledByDefault",
      isLanguageSpecific: true,
      defaultInsertionDelimiter: "\n\n",
      syntaxes: [
        {
          pattern: DEFAULT_PATTERN$1,
          description: "Level-four heading and its content.",
          cheatsheet: "Section level four"
        }
      ],
      examples: [
        {
          command: `${SET_SELECTION} ${VAR_SPOKEN_FORM} ${TARGET}`,
          description: `Selects the section level four containing the ${TARGET_DESC}.`
        }
      ]
    },
    sectionLevelFive: {
      name: "Section level five",
      group: { id: "sections", index: 5 },
      defaultSpokenForm: "five section",
      visibility: "disabledByDefault",
      isLanguageSpecific: true,
      defaultInsertionDelimiter: "\n\n",
      syntaxes: [
        {
          pattern: DEFAULT_PATTERN$1,
          description: "Level-five heading and its content.",
          cheatsheet: "Section level five"
        }
      ],
      examples: [
        {
          command: `${SET_SELECTION} ${VAR_SPOKEN_FORM} ${TARGET}`,
          description: `Selects the section level five containing the ${TARGET_DESC}.`
        }
      ]
    },
    sectionLevelSix: {
      name: "Section level six",
      group: { id: "sections", index: 6 },
      defaultSpokenForm: "six section",
      visibility: "disabledByDefault",
      isLanguageSpecific: true,
      defaultInsertionDelimiter: "\n\n",
      syntaxes: [
        {
          pattern: DEFAULT_PATTERN$1,
          description: "Level-six heading and its content.",
          cheatsheet: "Section level six"
        }
      ],
      examples: [
        {
          command: `${SET_SELECTION} ${VAR_SPOKEN_FORM} ${TARGET}`,
          description: `Selects the section level six containing the ${TARGET_DESC}.`
        }
      ]
    },
    // Group: notebook
    notebookCell: {
      name: "Notebook cell",
      group: { id: "notebook", index: 0 },
      defaultSpokenForm: "cell",
      isLanguageSpecific: false,
      syntaxes: [
        {
          pattern: DEFAULT_PATTERN$1,
          description: "Notebook cell or Markdown fenced code block.",
          cheatsheet: "Notebook cell"
        }
      ],
      examples: [
        {
          command: `${SET_SELECTION} ${VAR_SPOKEN_FORM} ${TARGET}`,
          description: `Selects the notebook cell containing the ${TARGET_DESC}.`
        }
      ]
    },
    // Group: private
    "private.fieldAccess": {
      name: "Field access",
      group: { id: "private", index: 0 },
      defaultSpokenForm: "access",
      visibility: "private",
      isLanguageSpecific: true,
      syntaxes: [
        {
          pattern: DEFAULT_PATTERN$1,
          description: "Field access.",
          cheatsheet: "Field access"
        }
      ],
      examples: [
        {
          command: `${SET_SELECTION} ${VAR_SPOKEN_FORM} ${TARGET}`,
          description: `Selects the field access containing the ${TARGET_DESC}.`
        }
      ]
    },
    string: {
      name: "String",
      group: { id: "private", index: 1 },
      defaultSpokenForm: "parse tree string",
      visibility: "private",
      isLanguageSpecific: true,
      syntaxes: [
        {
          pattern: DEFAULT_PATTERN$1,
          description: "String.",
          cheatsheet: "String"
        }
      ],
      examples: [
        {
          command: `${SET_SELECTION} ${VAR_SPOKEN_FORM} ${TARGET}`,
          description: `Selects the string containing the ${TARGET_DESC}.`
        }
      ]
    },
    textFragment: {
      name: "Text fragment",
      group: { id: "private", index: 2 },
      defaultSpokenForm: "text fragment",
      visibility: "private",
      isLanguageSpecific: true,
      syntaxes: [
        {
          pattern: DEFAULT_PATTERN$1,
          description: "Text fragment.",
          cheatsheet: "Text fragment"
        }
      ],
      examples: [
        {
          command: `${SET_SELECTION} ${VAR_SPOKEN_FORM} ${TARGET}`,
          description: `Selects the text fragment containing the ${TARGET_DESC}.`
        }
      ]
    },
    disqualifyDelimiter: {
      name: "Disqualify delimiter",
      group: { id: "private", index: 3 },
      defaultSpokenForm: "disqualify delimiter",
      visibility: "private",
      isLanguageSpecific: true,
      syntaxes: [
        {
          pattern: DEFAULT_PATTERN$1,
          description: "Disqualify delimiter.",
          cheatsheet: "Disqualify delimiter"
        }
      ],
      examples: [
        {
          command: `${SET_SELECTION} ${VAR_SPOKEN_FORM} ${TARGET}`,
          description: `Selects the disqualify delimiter containing the ${TARGET_DESC}.`
        }
      ]
    },
    pairDelimiter: {
      name: "Pair delimiter",
      group: { id: "private", index: 4 },
      defaultSpokenForm: "pair delimiter",
      visibility: "private",
      isLanguageSpecific: true,
      syntaxes: [
        {
          pattern: DEFAULT_PATTERN$1,
          description: "Pair delimiter.",
          cheatsheet: "Pair delimiter"
        }
      ],
      examples: [
        {
          command: `${SET_SELECTION} ${VAR_SPOKEN_FORM} ${TARGET}`,
          description: `Selects the pair delimiter containing the ${TARGET_DESC}.`
        }
      ]
    },
    surroundingPairInterior: {
      name: "Surrounding pair interior",
      group: { id: "private", index: 6 },
      visibility: "private",
      isLanguageSpecific: false,
      syntaxes: [],
      examples: []
    },
    customRegex: {
      name: "Custom regex",
      group: { id: "private", index: 7 },
      visibility: "private",
      isLanguageSpecific: false,
      syntaxes: [],
      examples: []
    }
  };
  new Set(
    simpleScopeTypeTypes.filter((scopeType) => {
      const reference = scopeReferences[scopeType];
      return reference.isPseudoScope;
    })
  );
  const markDefaultSpokenForms = {
    cursor: "this"
  };
  const DEFAULT_PATTERN = `${VAR_SPOKEN_FORM} ${VAR_TARGET}`;
  const DEFAULT_COMMAND = `${VAR_SPOKEN_FORM} ${TARGET}`;
  const CURLY = pairedDelimiterReferences.curlyBrackets.defaultSpokenForm;
  const SQUARE = pairedDelimiterReferences.squareBrackets.defaultSpokenForm;
  const ITEM = scopeReferences.collectionItem.defaultSpokenForm;
  const VALUE = scopeReferences.value.defaultSpokenForm;
  const INSTANCE = scopeReferences.instance.defaultSpokenForm;
  const FUNCTION = scopeReferences.namedFunction.defaultSpokenForm;
  const TOKEN = scopeReferences.token.defaultSpokenForm;
  const EVERY = modifierReferences.everyScope.defaultSpokenForm;
  const NEXT = modifierExtraReferences.next.defaultSpokenForm;
  const WITH = connectiveDefaultSpokenForms.swapConnective;
  const AT = connectiveDefaultSpokenForms.at;
  const ON = connectiveDefaultSpokenForms.on;
  const SLICE = connectiveDefaultSpokenForms.verticalRange;
  const CURRENT_SELECTION = markDefaultSpokenForms.cursor;
  const AFTER = insertionModeDefaultSpokenForms.after;
  const TO = insertionModeDefaultSpokenForms.to;
  const MULTI_TARGET_CURSOR_DESCRIPTION = "When used with a list target, this action creates one cursor for each target.";
  const CLONE_SELECTION_DESCRIPTION = "After insertion, each selection moves to its newly created copy.";
  const SCOPE_INSERTION_DESCRIPTION = "Scope defaults to line. When used with a provided scope target, this action inserts the delimiters or spacing required for a new instance of that scope.";
  const REORDER_DESCRIPTION = "This action changes the order of multiple target contents. The targets can come from a list or range target, or from existing multiple selections.";
  const PAIRED_DELIMITER_DESCRIPTION = "See [paired delimiters](../paired-delimiters.md) for the available pairs.";
  const talonSideActionNames = [
    "applyFormatter",
    "nextHomophone"
  ];
  const actionReferences = {
    // Group: cursor
    setSelection: {
      name: "Select",
      defaultSpokenForm: SET_SELECTION,
      group: { id: "cursor", index: 0 },
      description: MULTI_TARGET_CURSOR_DESCRIPTION,
      syntaxes: [
        {
          pattern: DEFAULT_PATTERN,
          description: `Select ${VAR_TARGET}.`,
          cheatsheet: "Select"
        }
      ],
      examples: [
        {
          command: DEFAULT_COMMAND,
          description: `Selects the ${TARGET_DESC}.`
        }
      ]
    },
    setSelectionBefore: {
      name: "Set selection before",
      defaultSpokenForm: "pre",
      group: { id: "cursor", index: 1 },
      description: MULTI_TARGET_CURSOR_DESCRIPTION,
      syntaxes: [
        {
          pattern: DEFAULT_PATTERN,
          description: `Set empty selection before ${VAR_TARGET}.`,
          cheatsheet: "Set selection before"
        }
      ],
      examples: [
        {
          command: DEFAULT_COMMAND,
          description: `Places the cursor before the ${TARGET_DESC}.`
        }
      ]
    },
    setSelectionAfter: {
      name: "Set selection after",
      defaultSpokenForm: "post",
      group: { id: "cursor", index: 2 },
      description: MULTI_TARGET_CURSOR_DESCRIPTION,
      syntaxes: [
        {
          pattern: DEFAULT_PATTERN,
          description: `Set empty selection after ${VAR_TARGET}.`,
          cheatsheet: "Set selection after"
        }
      ],
      examples: [
        {
          command: DEFAULT_COMMAND,
          description: `Places the cursor after the ${TARGET_DESC}.`
        }
      ]
    },
    addSelection: {
      name: "Add selection",
      defaultSpokenForm: "append",
      group: { id: "cursor", index: 3 },
      syntaxes: [
        {
          pattern: DEFAULT_PATTERN,
          description: `Adds ${VAR_TARGET} to the current selection set.`,
          cheatsheet: "Add selection"
        }
      ],
      examples: [
        {
          command: DEFAULT_COMMAND,
          description: `Adds the ${TARGET_DESC} to the current selections.`
        }
      ]
    },
    addSelectionBefore: {
      name: "Add selection before",
      defaultSpokenForm: "append pre",
      group: { id: "cursor", index: 4 },
      syntaxes: [
        {
          pattern: DEFAULT_PATTERN,
          description: `Adds empty selection before ${VAR_TARGET} to the current selection set.`,
          cheatsheet: "Add selection before"
        }
      ],
      examples: [
        {
          command: DEFAULT_COMMAND,
          description: `Adds an empty selection before the ${TARGET_DESC}.`
        }
      ]
    },
    addSelectionAfter: {
      name: "Add selection after",
      defaultSpokenForm: "append post",
      group: { id: "cursor", index: 5 },
      syntaxes: [
        {
          pattern: DEFAULT_PATTERN,
          description: `Adds empty selection after ${VAR_TARGET} to the current selection set.`,
          cheatsheet: "Add selection after"
        }
      ],
      examples: [
        {
          command: DEFAULT_COMMAND,
          description: `Adds an empty selection after the ${TARGET_DESC}.`
        }
      ]
    },
    deselect: {
      name: "Deselect",
      defaultSpokenForm: "give",
      group: { id: "cursor", index: 6 },
      syntaxes: [
        {
          pattern: DEFAULT_PATTERN,
          description: `Deselect ${VAR_TARGET}.`,
          cheatsheet: "Deselect"
        }
      ],
      examples: [
        {
          command: DEFAULT_COMMAND,
          description: `Removes the ${TARGET_DESC} from the current selections.`
        }
      ]
    },
    // Group: change
    clearAndSetSelection: {
      name: "Change",
      defaultSpokenForm: "change",
      group: { id: "change", index: 0 },
      legacySpokenForms: ["clear"],
      syntaxes: [
        {
          pattern: DEFAULT_PATTERN,
          description: `Change ${VAR_TARGET} by clearing it and leaving the cursor in its place.`,
          cheatsheet: "Change"
        }
      ],
      examples: [
        {
          command: DEFAULT_COMMAND,
          description: `Changes the ${TARGET_DESC} by clearing it and leaving the cursor in its place.`
        }
      ]
    },
    remove: {
      name: "Remove",
      defaultSpokenForm: REMOVE,
      group: { id: "change", index: 1 },
      description: "This action can be used to remove a target without moving the cursor.",
      syntaxes: [
        {
          pattern: DEFAULT_PATTERN,
          description: `Remove ${VAR_TARGET}.`,
          cheatsheet: "Remove"
        }
      ],
      examples: [
        {
          command: DEFAULT_COMMAND,
          description: `Removes the ${TARGET_DESC}.`
        }
      ]
    },
    // Group: clipboard
    cutToClipboard: {
      name: "Cut to clipboard",
      defaultSpokenForm: "carve",
      group: { id: "clipboard", index: 0 },
      syntaxes: [
        {
          pattern: DEFAULT_PATTERN,
          description: `Cut ${VAR_TARGET} to clipboard.`,
          cheatsheet: "Cut to clipboard"
        }
      ],
      examples: [
        {
          command: DEFAULT_COMMAND,
          description: `Cuts the ${TARGET_DESC} to the clipboard.`
        }
      ]
    },
    copyToClipboard: {
      name: "Copy to clipboard",
      defaultSpokenForm: "copy",
      group: { id: "clipboard", index: 1 },
      syntaxes: [
        {
          pattern: DEFAULT_PATTERN,
          description: `Copy ${VAR_TARGET} to clipboard.`,
          cheatsheet: "Copy to clipboard"
        }
      ],
      examples: [
        {
          command: DEFAULT_COMMAND,
          description: `Copies the ${TARGET_DESC} to the clipboard.`
        }
      ]
    },
    pasteFromClipboard: {
      name: "Paste from clipboard",
      defaultSpokenForm: "paste",
      group: { id: "clipboard", index: 2 },
      syntaxes: [
        {
          pattern: `${VAR_SPOKEN_FORM} ${VAR_DESTINATION}`,
          description: `Paste from clipboard at ${VAR_DESTINATION}.`,
          cheatsheet: `Paste from clipboard at ${VAR_DESTINATION}`
        }
      ],
      examples: [
        {
          command: `${VAR_SPOKEN_FORM} ${AFTER} ${TARGET}`,
          description: `Pastes the clipboard contents after the ${TARGET_DESC}.`
        }
      ]
    },
    // Group: insert
    insertCopyAfter: {
      name: "Insert copy after",
      defaultSpokenForm: "clone",
      group: { id: "insert", index: 0 },
      description: CLONE_SELECTION_DESCRIPTION,
      syntaxes: [
        {
          pattern: DEFAULT_PATTERN,
          description: `Insert copy after ${VAR_TARGET}.`,
          cheatsheet: "Insert copy after"
        }
      ],
      examples: [
        {
          command: `${VAR_SPOKEN_FORM} ${FUNCTION} ${TARGET}`,
          description: `Inserts a copy of the function containing the ${TARGET_DESC} after itself.`
        }
      ]
    },
    insertCopyBefore: {
      name: "Insert copy before",
      defaultSpokenForm: "clone up",
      group: { id: "insert", index: 1 },
      description: CLONE_SELECTION_DESCRIPTION,
      syntaxes: [
        {
          pattern: DEFAULT_PATTERN,
          description: `Insert copy before ${VAR_TARGET}.`,
          cheatsheet: "Insert copy before"
        }
      ],
      examples: [
        {
          command: `${VAR_SPOKEN_FORM} ${FUNCTION} ${TARGET}`,
          description: `Inserts a copy of the function containing the ${TARGET_DESC} before itself.`
        }
      ]
    },
    replaceWithTarget: {
      name: "Replace with target",
      defaultSpokenForm: "bring",
      group: { id: "insert", index: 2 },
      syntaxes: [
        {
          pattern: DEFAULT_PATTERN,
          description: `Insert copy of ${VAR_TARGET} at selection.`,
          cheatsheet: `Insert copy of ${VAR_TARGET} at selection`
        },
        {
          pattern: `${VAR_SPOKEN_FORM} ${VAR_TARGET} ${VAR_DESTINATION}`,
          description: `Copy ${VAR_TARGET} to ${VAR_DESTINATION}.`,
          cheatsheet: `Copy ${VAR_TARGET} to ${VAR_DESTINATION}`
        }
      ],
      examples: [
        {
          command: DEFAULT_COMMAND,
          description: `Inserts a copy of the ${TARGET_DESC} at the current selection.`
        },
        {
          command: `${VAR_SPOKEN_FORM} ${TARGET} ${TO} ${TARGET_2}`,
          description: `Replaces the ${TARGET_2_DESC} with a copy of the ${TARGET_DESC}.`
        }
      ]
    },
    callAsFunction: {
      name: "Call as function",
      defaultSpokenForm: "call",
      group: { id: "insert", index: 3 },
      syntaxes: [
        {
          pattern: DEFAULT_PATTERN,
          description: `Insert call to ${VAR_TARGET} on selection.`,
          cheatsheet: `Insert call to ${VAR_TARGET} on selection`
        },
        {
          pattern: `${VAR_SPOKEN_FORM} ${VAR_TARGET_1} ${ON} ${VAR_TARGET_2}`,
          description: `Insert call to ${VAR_TARGET_1} on ${VAR_TARGET_2}.`,
          cheatsheet: `Insert call to ${VAR_TARGET_1} on ${VAR_TARGET_2}`
        }
      ],
      examples: [
        {
          command: DEFAULT_COMMAND,
          description: `Inserts a call to the ${TARGET_DESC} at the current selection.`
        },
        {
          command: `${VAR_SPOKEN_FORM} ${TARGET} ${ON} ${TARGET_2}`,
          description: `Inserts a call to the ${TARGET_DESC} on the ${TARGET_2_DESC}.`
        }
      ]
    },
    // Group: swap
    swapTargets: {
      name: "Swap targets",
      defaultSpokenForm: "swap",
      group: { id: "swap", index: 0 },
      description: "When both operands contain multiple targets, their targets are paired by position and swapped.",
      syntaxes: [
        {
          pattern: `${VAR_SPOKEN_FORM} ${WITH} ${VAR_TARGET}`,
          description: `Swap selection with ${VAR_TARGET}.`,
          cheatsheet: `Swap selection with ${VAR_TARGET}`
        },
        {
          pattern: `${VAR_SPOKEN_FORM} ${VAR_TARGET_1} ${WITH} ${VAR_TARGET_2}`,
          description: `Swap ${VAR_TARGET_1} with ${VAR_TARGET_2}.`,
          cheatsheet: `Swap ${VAR_TARGET_1} with ${VAR_TARGET_2}`
        }
      ],
      examples: [
        {
          command: `${VAR_SPOKEN_FORM} ${WITH} ${TARGET}`,
          description: `Swaps the current selection with the ${TARGET_DESC}.`
        },
        {
          command: `${VAR_SPOKEN_FORM} ${TARGET} ${WITH} ${TARGET_2}`,
          description: `Swaps the ${TARGET_DESC} and the ${TARGET_2_DESC}.`
        }
      ]
    },
    // Group: move
    moveToTarget: {
      name: "Move to target",
      defaultSpokenForm: "move",
      group: { id: "move", index: 0 },
      description: "A target destination is replaced, while a position destination such as `before` or `after` inserts there. The source is removed from its original location in either case.",
      syntaxes: [
        {
          pattern: DEFAULT_PATTERN,
          description: `Move ${VAR_TARGET} to selection.`,
          cheatsheet: `Move ${VAR_TARGET} to selection`
        },
        {
          pattern: `${VAR_SPOKEN_FORM} ${VAR_TARGET} ${VAR_DESTINATION}`,
          description: `Move ${VAR_TARGET} to ${VAR_DESTINATION}.`,
          cheatsheet: `Move ${VAR_TARGET} to ${VAR_DESTINATION}`
        }
      ],
      examples: [
        {
          command: DEFAULT_COMMAND,
          description: `Moves the ${TARGET_DESC} to the current selection.`
        },
        {
          command: `${VAR_SPOKEN_FORM} ${TARGET} ${AFTER} ${TARGET_2}`,
          description: `Moves the ${TARGET_DESC} to after the ${TARGET_2_DESC}.`
        }
      ]
    },
    // Group: indentation
    indentLine: {
      name: "Indent line",
      defaultSpokenForm: "indent",
      group: { id: "indentation", index: 0 },
      syntaxes: [
        {
          pattern: DEFAULT_PATTERN,
          description: `Indent line containing ${VAR_TARGET}.`,
          cheatsheet: "Indent line"
        }
      ],
      examples: [
        {
          command: DEFAULT_COMMAND,
          description: `Indents the line containing the ${TARGET_DESC}.`
        }
      ]
    },
    outdentLine: {
      name: "Outdent line",
      defaultSpokenForm: "dedent",
      group: { id: "indentation", index: 1 },
      syntaxes: [
        {
          pattern: DEFAULT_PATTERN,
          description: `Outdent line containing ${VAR_TARGET}.`,
          cheatsheet: "Outdent line"
        }
      ],
      examples: [
        {
          command: DEFAULT_COMMAND,
          description: `Decreases the indentation of the line containing the ${TARGET_DESC}.`
        }
      ]
    },
    // Group: emptyLines
    editNewLineBefore: {
      name: "Edit new line/scope before",
      defaultSpokenForm: "drink",
      group: { id: "emptyLines", index: 0 },
      description: SCOPE_INSERTION_DESCRIPTION,
      syntaxes: [
        {
          pattern: DEFAULT_PATTERN,
          description: `Edit new line before ${VAR_TARGET}.`,
          cheatsheet: "Edit new line before"
        },
        {
          pattern: `${VAR_SPOKEN_FORM} ${VAR_SCOPE} ${VAR_TARGET}`,
          description: `Edit new ${VAR_SCOPE} before ${VAR_TARGET}.`,
          cheatsheet: `Edit new ${VAR_SCOPE} before`
        }
      ],
      examples: [
        {
          command: DEFAULT_COMMAND,
          description: `Inserts a new line above the ${TARGET_DESC} and moves the cursor to it.`
        },
        {
          command: `${VAR_SPOKEN_FORM} ${ITEM} ${TARGET}`,
          description: `Inserts the delimiters for a new collection item before the item containing the ${TARGET_DESC} and moves the cursor there.`
        }
      ]
    },
    editNewLineAfter: {
      name: "Edit new line/scope after",
      defaultSpokenForm: "pour",
      group: { id: "emptyLines", index: 1 },
      description: SCOPE_INSERTION_DESCRIPTION,
      syntaxes: [
        {
          pattern: DEFAULT_PATTERN,
          description: `Edit new line after ${VAR_TARGET}.`,
          cheatsheet: "Edit new line after"
        },
        {
          pattern: `${VAR_SPOKEN_FORM} ${VAR_SCOPE} ${VAR_TARGET}`,
          description: `Edit new ${VAR_SCOPE} after ${VAR_TARGET}.`,
          cheatsheet: `Edit new ${VAR_SCOPE} after`
        }
      ],
      examples: [
        {
          command: DEFAULT_COMMAND,
          description: `Inserts a new line below the ${TARGET_DESC} and moves the cursor to it.`
        },
        {
          command: `${VAR_SPOKEN_FORM} ${ITEM} ${TARGET}`,
          description: `Inserts the delimiters for a new collection item after the item containing the ${TARGET_DESC} and moves the cursor there.`
        }
      ]
    },
    insertEmptyLineBefore: {
      name: "Insert empty line/scope before",
      defaultSpokenForm: "drop",
      group: { id: "emptyLines", index: 2 },
      description: SCOPE_INSERTION_DESCRIPTION,
      syntaxes: [
        {
          pattern: DEFAULT_PATTERN,
          description: `Insert empty line/scope before ${VAR_TARGET}.`,
          cheatsheet: "Insert empty line/scope before"
        }
      ],
      examples: [
        {
          command: DEFAULT_COMMAND,
          description: `Inserts an empty line above the ${TARGET_DESC} without moving the cursor.`
        },
        {
          command: `${VAR_SPOKEN_FORM} ${ITEM} ${TARGET}`,
          description: `Inserts the required delimiter before the collection item containing the ${TARGET_DESC}.`
        }
      ]
    },
    insertEmptyLineAfter: {
      name: "Insert empty line/scope after",
      defaultSpokenForm: "float",
      group: { id: "emptyLines", index: 3 },
      description: SCOPE_INSERTION_DESCRIPTION,
      syntaxes: [
        {
          pattern: DEFAULT_PATTERN,
          description: `Insert empty line/scope after ${VAR_TARGET}.`,
          cheatsheet: "Insert empty line/scope after"
        }
      ],
      examples: [
        {
          command: DEFAULT_COMMAND,
          description: `Inserts an empty line below the ${TARGET_DESC} without moving the cursor.`
        },
        {
          command: `${VAR_SPOKEN_FORM} ${ITEM} ${TARGET}`,
          description: `Inserts the required delimiter after the collection item containing the ${TARGET_DESC}.`
        }
      ]
    },
    insertEmptyLinesAround: {
      name: "Insert empty lines/scopes around",
      defaultSpokenForm: "puff",
      group: { id: "emptyLines", index: 4 },
      description: SCOPE_INSERTION_DESCRIPTION,
      syntaxes: [
        {
          pattern: DEFAULT_PATTERN,
          description: `Insert empty lines/scopes around ${VAR_TARGET}.`,
          cheatsheet: "Insert empty lines/scopes around"
        }
      ],
      examples: [
        {
          command: DEFAULT_COMMAND,
          description: `Inserts empty lines around the line containing the ${TARGET_DESC} without moving the cursor.`
        },
        {
          command: `${VAR_SPOKEN_FORM} ${TOKEN} ${TARGET}`,
          description: `Inserts spaces around the ${TARGET_DESC}.`
        }
      ]
    },
    // Group: reorder
    reverseTargets: {
      name: "Reverse targets",
      defaultSpokenForm: "reverse",
      group: { id: "reorder", index: 0 },
      description: REORDER_DESCRIPTION,
      syntaxes: [
        {
          pattern: DEFAULT_PATTERN,
          description: `Reverse ${VAR_TARGET}s.`,
          cheatsheet: "Reverse targets"
        }
      ],
      examples: [
        {
          command: `${VAR_SPOKEN_FORM} ${EVERY} ${ITEM} ${TARGET}`,
          description: `Reverses the collection items associated with the ${TARGET_DESC}.`
        },
        {
          command: `${VAR_SPOKEN_FORM} ${LINE} ${TARGET} ${SLICE} ${TARGET_2}`,
          description: `Reverses the lines from the ${TARGET_DESC} through the ${TARGET_2_DESC}.`
        },
        {
          command: `${VAR_SPOKEN_FORM} ${CURRENT_SELECTION}`,
          description: "Reverses the current selections."
        }
      ]
    },
    randomizeTargets: {
      name: "Randomize targets",
      defaultSpokenForm: "shuffle",
      group: { id: "reorder", index: 1 },
      description: REORDER_DESCRIPTION,
      syntaxes: [
        {
          pattern: DEFAULT_PATTERN,
          description: `Randomize ${VAR_TARGET}s.`,
          cheatsheet: "Randomize targets"
        }
      ],
      examples: [
        {
          command: `${VAR_SPOKEN_FORM} ${EVERY} ${ITEM} ${TARGET}`,
          description: `Randomizes the collection items associated with the ${TARGET_DESC}.`
        },
        {
          command: `${VAR_SPOKEN_FORM} ${LINE} ${TARGET} ${SLICE} ${TARGET_2}`,
          description: `Randomizes the lines from the ${TARGET_DESC} through the ${TARGET_2_DESC}.`
        },
        {
          command: `${VAR_SPOKEN_FORM} ${CURRENT_SELECTION}`,
          description: "Randomizes the current selections."
        }
      ]
    },
    sortTargets: {
      name: "Sort targets",
      defaultSpokenForm: "sort",
      group: { id: "reorder", index: 2 },
      description: REORDER_DESCRIPTION,
      syntaxes: [
        {
          pattern: DEFAULT_PATTERN,
          description: `Sort ${VAR_TARGET}s.`,
          cheatsheet: "Sort targets"
        }
      ],
      examples: [
        {
          command: `${VAR_SPOKEN_FORM} ${EVERY} ${ITEM} ${TARGET}`,
          description: `Sorts the collection items associated with the ${TARGET_DESC}.`
        },
        {
          command: `${VAR_SPOKEN_FORM} ${LINE} ${TARGET} ${SLICE} ${TARGET_2}`,
          description: `Sorts the lines from the ${TARGET_DESC} through the ${TARGET_2_DESC}.`
        },
        {
          command: `${VAR_SPOKEN_FORM} ${CURRENT_SELECTION}`,
          description: "Sorts the current selections."
        }
      ]
    },
    // Group: wrap
    wrapWithPairedDelimiter: {
      name: "Wrap with paired delimiter/snippet",
      defaultSpokenForm: "wrap",
      group: { id: "wrap", index: 0 },
      description: PAIRED_DELIMITER_DESCRIPTION,
      syntaxes: [
        {
          pattern: `${VAR_PAIR} ${VAR_SPOKEN_FORM} ${VAR_TARGET}`,
          description: `Wrap ${VAR_TARGET} with ${VAR_PAIR}.`,
          cheatsheet: `Wrap ${VAR_TARGET} with ${VAR_PAIR}`
        },
        {
          pattern: `${VAR_SNIPPET} ${VAR_SPOKEN_FORM} ${VAR_TARGET}`,
          description: `Wrap ${VAR_TARGET} with ${VAR_SNIPPET}.`,
          cheatsheet: `Wrap ${VAR_TARGET} with ${VAR_SNIPPET}`
        }
      ],
      examples: [
        {
          command: `${SQUARE} ${VAR_SPOKEN_FORM} ${TARGET}`,
          description: `Wraps the ${TARGET_DESC} in square brackets.`
        },
        {
          command: `${SNIPPET_IF} ${VAR_SPOKEN_FORM} ${TARGET}`,
          description: `Wraps the ${TARGET_DESC} in an if-statement snippet.`
        }
      ]
    },
    rewrapWithPairedDelimiter: {
      name: "Rewrap with paired delimiter",
      csv_id: "rewrap",
      defaultSpokenForm: "repack",
      group: { id: "wrap", index: 1 },
      description: PAIRED_DELIMITER_DESCRIPTION,
      syntaxes: [
        {
          pattern: `${VAR_PAIR} ${VAR_SPOKEN_FORM} ${VAR_TARGET}`,
          description: `Rewrap ${VAR_TARGET} with ${VAR_PAIR}.`,
          cheatsheet: `Rewrap ${VAR_TARGET} with ${VAR_PAIR}`
        }
      ],
      examples: [
        {
          command: `${CURLY} ${VAR_SPOKEN_FORM} ${TARGET}`,
          description: `Replaces the paired delimiters around the ${TARGET_DESC} with curly brackets.`
        }
      ]
    },
    // Group: numbers
    increment: {
      name: "Increment",
      defaultSpokenForm: "increment",
      group: { id: "numbers", index: 0 },
      syntaxes: [
        {
          pattern: DEFAULT_PATTERN,
          description: `Increment number at ${VAR_TARGET}.`,
          cheatsheet: "Increment number"
        }
      ],
      examples: [
        {
          command: `${VAR_SPOKEN_FORM} ${TARGET_NUMBER}`,
          description: `Increments the ${TARGET_NUMBER_DESC}.`
        }
      ]
    },
    decrement: {
      name: "Decrement",
      defaultSpokenForm: "decrement",
      group: { id: "numbers", index: 1 },
      syntaxes: [
        {
          pattern: DEFAULT_PATTERN,
          description: `Decrement number at ${VAR_TARGET}.`,
          cheatsheet: "Decrement number"
        }
      ],
      examples: [
        {
          command: `${VAR_SPOKEN_FORM} ${TARGET_NUMBER}`,
          description: `Decrements the number at the ${TARGET_NUMBER_DESC}.`
        }
      ]
    },
    // Group: refactor
    rename: {
      name: "Rename",
      defaultSpokenForm: "rename",
      group: { id: "refactor", index: 0 },
      description: "Uses the editor's rename operation.",
      syntaxes: [
        {
          pattern: DEFAULT_PATTERN,
          description: `Rename ${VAR_TARGET}.`,
          cheatsheet: "Rename"
        }
      ],
      examples: [
        {
          command: DEFAULT_COMMAND,
          description: `Starts renaming the ${TARGET_DESC}.`
        }
      ]
    },
    extractVariable: {
      name: "Extract variable",
      defaultSpokenForm: "extract",
      group: { id: "refactor", index: 1 },
      description: "Uses the editor's extract-variable refactoring.",
      syntaxes: [
        {
          pattern: DEFAULT_PATTERN,
          description: `Extract variable from ${VAR_TARGET}.`,
          cheatsheet: "Extract variable"
        }
      ],
      examples: [
        {
          command: `${VAR_SPOKEN_FORM} ${VALUE} ${TARGET}`,
          description: `Extracts the value containing the ${TARGET_DESC} into a variable.`
        }
      ]
    },
    showQuickFix: {
      name: "Show quick fix",
      defaultSpokenForm: "quick fix",
      description: "Shows the editor's quick fix menu.",
      group: { id: "refactor", index: 2 },
      syntaxes: [
        {
          pattern: DEFAULT_PATTERN,
          description: `Show quick fix for ${VAR_TARGET}.`,
          cheatsheet: "Show quick fix"
        }
      ],
      examples: [
        {
          command: DEFAULT_COMMAND,
          description: `Shows quick fixes for the ${TARGET_DESC}.`
        }
      ]
    },
    // Group: joinBreak
    joinLines: {
      name: "Join lines",
      defaultSpokenForm: "join",
      group: { id: "joinBreak", index: 0 },
      description: "When the target spans multiple lines, joins all of those lines; otherwise joins the target's line with the following line.",
      syntaxes: [
        {
          pattern: DEFAULT_PATTERN,
          description: `Join lines at ${VAR_TARGET}.`,
          cheatsheet: "Join lines"
        }
      ],
      examples: [
        {
          command: DEFAULT_COMMAND,
          description: `Joins the line containing the ${TARGET_DESC} with the following line.`
        }
      ]
    },
    breakLine: {
      name: "Break line",
      defaultSpokenForm: "break",
      group: { id: "joinBreak", index: 1 },
      syntaxes: [
        {
          pattern: DEFAULT_PATTERN,
          description: `Breaks the line before ${VAR_TARGET}.`,
          cheatsheet: "Breaks the line"
        }
      ],
      examples: [
        {
          command: DEFAULT_COMMAND,
          description: `Breaks the line before the ${TARGET_DESC}.`
        }
      ]
    },
    // Group: snippets
    generateSnippet: {
      name: "Generate snippet",
      defaultSpokenForm: "snip make",
      group: { id: "snippets", index: 0 },
      legacySpokenForms: ["snippet make"],
      syntaxes: [
        {
          pattern: DEFAULT_PATTERN,
          description: `Generate snippet from ${VAR_TARGET}.`,
          cheatsheet: "Generate snippet"
        }
      ],
      examples: [
        {
          command: `${VAR_SPOKEN_FORM} ${FUNCTION} ${TARGET}`,
          description: `Generates a snippet from the function containing the ${TARGET_DESC}.`
        }
      ]
    },
    insertSnippet: {
      name: "Insert snippet",
      defaultSpokenForm: "snip",
      group: { id: "snippets", index: 1 },
      syntaxes: [
        {
          pattern: `${VAR_SPOKEN_FORM} ${VAR_SNIPPET} ${VAR_DESTINATION}`,
          description: `Insert snippet at ${VAR_DESTINATION}.`,
          cheatsheet: `Insert snippet at ${VAR_DESTINATION}`
        }
      ],
      examples: [
        {
          command: `${VAR_SPOKEN_FORM} ${SNIPPET_IF} ${AFTER} ${TARGET}`,
          description: `Inserts an if-statement snippet after the ${TARGET_DESC}.`
        }
      ]
    },
    // Group: scroll
    scrollToTop: {
      name: "Scroll to top",
      defaultSpokenForm: "crown",
      description: `Scrolls the target to the top of the viewport. In a notebook scrolls the cell containing the target to the top of the viewport.`,
      group: { id: "scroll", index: 0 },
      syntaxes: [
        {
          pattern: DEFAULT_PATTERN,
          description: `Scroll ${VAR_TARGET} to top of the viewport.`,
          cheatsheet: "Scroll to top"
        }
      ],
      examples: [
        {
          command: DEFAULT_COMMAND,
          description: `Scrolls the ${TARGET_DESC} to the top of the viewport.`
        }
      ]
    },
    scrollToCenter: {
      name: "Scroll to center",
      defaultSpokenForm: "center",
      description: `Scrolls the target to the center of the viewport. In a notebook scrolls the cell containing the target to the center of the viewport.`,
      group: { id: "scroll", index: 1 },
      syntaxes: [
        {
          pattern: DEFAULT_PATTERN,
          description: `Scroll ${VAR_TARGET} to center of the viewport.`,
          cheatsheet: "Scroll to center"
        }
      ],
      examples: [
        {
          command: DEFAULT_COMMAND,
          description: `Scrolls the ${TARGET_DESC} to the center of the viewport.`
        }
      ]
    },
    scrollToBottom: {
      name: "Scroll to bottom",
      defaultSpokenForm: "bottom",
      description: `Scrolls the target to the bottom of the viewport. In a notebook this is not supported due to a limitation in VS Code's notebook API.`,
      group: { id: "scroll", index: 2 },
      syntaxes: [
        {
          pattern: DEFAULT_PATTERN,
          description: `Scroll ${VAR_TARGET} to bottom of the viewport.`,
          cheatsheet: "Scroll to bottom"
        }
      ],
      examples: [
        {
          command: DEFAULT_COMMAND,
          description: `Scrolls the ${TARGET_DESC} to the bottom of the viewport.`
        }
      ]
    },
    // Group: folding
    foldRegion: {
      name: "Fold region",
      defaultSpokenForm: "fold",
      group: { id: "folding", index: 0 },
      syntaxes: [
        {
          pattern: DEFAULT_PATTERN,
          description: `Fold region at ${VAR_TARGET}.`,
          cheatsheet: "Fold region"
        }
      ],
      examples: [
        {
          command: `${VAR_SPOKEN_FORM} ${FUNCTION} ${TARGET}`,
          description: `Folds the function containing the ${TARGET_DESC}.`
        }
      ]
    },
    unfoldRegion: {
      name: "Unfold region",
      defaultSpokenForm: "unfold",
      group: { id: "folding", index: 1 },
      syntaxes: [
        {
          pattern: DEFAULT_PATTERN,
          description: `Unfold region at ${VAR_TARGET}.`,
          cheatsheet: "Unfold region"
        }
      ],
      examples: [
        {
          command: `${VAR_SPOKEN_FORM} ${FUNCTION} ${TARGET}`,
          description: `Unfolds the function containing the ${TARGET_DESC}.`
        }
      ]
    },
    // Group: homophones
    nextHomophone: {
      name: "Next homophone",
      defaultSpokenForm: "phones",
      group: { id: "homophones", index: 0 },
      description: "Cycles through words that sound alike, such as changing `where` to `wear`.",
      syntaxes: [
        {
          pattern: DEFAULT_PATTERN,
          description: `Cycle to next homophone for ${VAR_TARGET}.`,
          cheatsheet: "Cycle to next homophone"
        }
      ],
      examples: [
        {
          command: DEFAULT_COMMAND,
          description: `Replaces the ${TARGET_DESC} with its next homophone.`
        }
      ]
    },
    // Group: format
    applyFormatter: {
      name: "Apply formatter",
      defaultSpokenForm: "format",
      group: { id: "format", index: 0 },
      syntaxes: [
        {
          pattern: `${VAR_SPOKEN_FORM} ${VAR_FORMATTER} ${AT} ${VAR_TARGET}`,
          description: `Reformat ${VAR_TARGET} as ${VAR_FORMATTER}.`,
          cheatsheet: `Reformat ${VAR_TARGET} as ${VAR_FORMATTER}`
        }
      ],
      examples: [
        {
          command: `${VAR_SPOKEN_FORM} ${FORMATTER_CAMEL} ${AT} ${TARGET}`,
          description: `Reformats the ${TARGET_DESC} as camel case.`
        }
      ]
    },
    // Group: instanceReference
    "experimental.setInstanceReference": {
      name: "Set instance reference",
      defaultSpokenForm: "from",
      group: { id: "instanceReference", index: 0 },
      description: `Sets the instance reference. This restricts the next instance search to a target. With \`"every instance"\`, the target defines the region to search; with \`"next instance"\`, it defines the position where the search begins.

Older Cursorless installations may have \`"from"\` disabled. Remove the leading \`-\` from its entry in \`experimental/experimental_actions.csv\` to enable it; see the [settings CSV documentation](../customization.md).`,
      syntaxes: [
        {
          pattern: DEFAULT_PATTERN,
          description: `Set instance reference to ${VAR_TARGET}.`,
          cheatsheet: "Set instance reference"
        }
      ],
      examples: [
        {
          command: `${VAR_SPOKEN_FORM} ${FUNCTION} ${TARGET} ${SET_SELECTION} ${EVERY} ${INSTANCE} ${TARGET_2}`,
          description: `Selects every instance of the ${TARGET_2_DESC} within the function containing the ${TARGET_DESC}.`
        },
        {
          command: `${VAR_SPOKEN_FORM} ${TARGET} ${SET_SELECTION} ${NEXT} ${INSTANCE} ${TARGET_2}`,
          description: `Selects the next instance of the ${TARGET_2_DESC}, searching from the ${TARGET_DESC}.`
        }
      ]
    },
    // Group: comment
    toggleLineComment: {
      name: "Toggle line comment",
      defaultSpokenForm: "comment",
      group: { id: "comment", index: 0 },
      syntaxes: [
        {
          pattern: DEFAULT_PATTERN,
          description: `Toggle line comment at ${VAR_TARGET}.`,
          cheatsheet: "Toggle line comment"
        }
      ],
      examples: [
        {
          command: DEFAULT_COMMAND,
          description: `Toggles the comment on the line containing the ${TARGET_DESC}.`
        }
      ]
    },
    // Group: breakpoint
    toggleLineBreakpoint: {
      name: "Toggle line/scope breakpoint",
      defaultSpokenForm: "break point",
      group: { id: "breakpoint", index: 0 },
      description: "Scope defaults to line.",
      syntaxes: [
        {
          pattern: DEFAULT_PATTERN,
          description: `Toggle breakpoint on line containing ${VAR_TARGET}.`,
          cheatsheet: "Toggle line breakpoint"
        },
        {
          pattern: `${VAR_SPOKEN_FORM} ${TOKEN} ${VAR_TARGET}`,
          description: `Toggle inline breakpoint at ${VAR_TARGET}.`,
          cheatsheet: "Toggle inline breakpoint"
        }
      ],
      examples: [
        {
          command: DEFAULT_COMMAND,
          description: `Toggles a breakpoint on the line containing the ${TARGET_DESC}.`
        },
        {
          command: `${VAR_SPOKEN_FORM} ${TOKEN} ${TARGET}`,
          description: `Toggles an inline breakpoint at the ${TARGET_DESC}.`
        }
      ]
    },
    // Group: navigation
    revealDefinition: {
      name: "Reveal definition",
      defaultSpokenForm: "define",
      group: { id: "navigation", index: 0 },
      syntaxes: [
        {
          pattern: DEFAULT_PATTERN,
          description: `Reveal definition of ${VAR_TARGET}.`,
          cheatsheet: "Reveal definition"
        }
      ],
      examples: [
        {
          command: DEFAULT_COMMAND,
          description: `Opens the definition of the ${TARGET_DESC}.`
        }
      ]
    },
    revealTypeDefinition: {
      name: "Reveal type definition",
      defaultSpokenForm: "type deaf",
      group: { id: "navigation", index: 1 },
      syntaxes: [
        {
          pattern: DEFAULT_PATTERN,
          description: `Reveal type definition of ${VAR_TARGET}.`,
          cheatsheet: "Reveal type definition"
        }
      ],
      examples: [
        {
          command: DEFAULT_COMMAND,
          description: `Opens the type definition of the ${TARGET_DESC}.`
        }
      ]
    },
    showReferences: {
      name: "Show references",
      defaultSpokenForm: "reference",
      group: { id: "navigation", index: 2 },
      syntaxes: [
        {
          pattern: DEFAULT_PATTERN,
          description: `Show references for ${VAR_TARGET}.`,
          cheatsheet: "Show references"
        }
      ],
      examples: [
        {
          command: DEFAULT_COMMAND,
          description: `Shows references to the ${TARGET_DESC}.`
        }
      ]
    },
    showHover: {
      name: "Show hover",
      defaultSpokenForm: "hover",
      group: { id: "navigation", index: 3 },
      syntaxes: [
        {
          pattern: DEFAULT_PATTERN,
          description: `Show hover for ${VAR_TARGET}.`,
          cheatsheet: "Show hover"
        }
      ],
      examples: [
        {
          command: DEFAULT_COMMAND,
          description: `Shows hover information for the ${TARGET_DESC}.`
        }
      ]
    },
    findInDocument: {
      name: "Find in document",
      defaultSpokenForm: "scout",
      group: { id: "navigation", index: 4 },
      syntaxes: [
        {
          pattern: DEFAULT_PATTERN,
          description: `Find ${VAR_TARGET} in document.`,
          cheatsheet: "Find in document"
        }
      ],
      examples: [
        {
          command: DEFAULT_COMMAND,
          description: `Searches the current document for the ${TARGET_DESC}.`
        }
      ]
    },
    findInWorkspace: {
      name: "Find in workspace",
      defaultSpokenForm: "scout all",
      group: { id: "navigation", index: 5 },
      syntaxes: [
        {
          pattern: DEFAULT_PATTERN,
          description: `Find ${VAR_TARGET} in workspace.`,
          cheatsheet: "Find in workspace"
        }
      ],
      examples: [
        {
          command: DEFAULT_COMMAND,
          description: `Searches the workspace for the ${TARGET_DESC}.`
        }
      ]
    },
    followLink: {
      name: "Follow link",
      defaultSpokenForm: "follow",
      group: { id: "navigation", index: 6 },
      syntaxes: [
        {
          pattern: DEFAULT_PATTERN,
          description: `Follow link at ${VAR_TARGET}.`,
          cheatsheet: "Follow link"
        }
      ],
      examples: [
        {
          command: DEFAULT_COMMAND,
          description: `Opens the link containing the ${TARGET_DESC}.`
        }
      ]
    },
    followLinkAside: {
      name: "Follow link aside",
      defaultSpokenForm: "follow split",
      group: { id: "navigation", index: 7 },
      syntaxes: [
        {
          pattern: DEFAULT_PATTERN,
          description: `Follow link at ${VAR_TARGET} aside (e.g. in a split view).`,
          cheatsheet: "Follow link aside"
        }
      ],
      examples: [
        {
          command: DEFAULT_COMMAND,
          description: `Opens the link containing the ${TARGET_DESC} in a split view.`
        }
      ]
    },
    showDebugHover: {
      name: "Show debug hover",
      defaultSpokenForm: "inspect",
      group: { id: "navigation", index: 8 },
      syntaxes: [
        {
          pattern: DEFAULT_PATTERN,
          description: `Show debug hover for ${VAR_TARGET}.`,
          cheatsheet: "Show debug hover"
        }
      ],
      examples: [
        {
          command: DEFAULT_COMMAND,
          description: `Shows debug information for the ${TARGET_DESC}.`
        }
      ]
    },
    // Group: git
    gitAccept: {
      name: "Git accept",
      defaultSpokenForm: "git accept",
      group: { id: "git", index: 0 },
      syntaxes: [
        {
          pattern: DEFAULT_PATTERN,
          description: `Accept Git change at ${VAR_TARGET}.`,
          cheatsheet: "Git accept"
        }
      ],
      examples: [
        {
          command: DEFAULT_COMMAND,
          description: `Accepts the Git change on the line containing the ${TARGET_DESC}.`
        }
      ]
    },
    gitRevert: {
      name: "Git revert",
      defaultSpokenForm: "git revert",
      group: { id: "git", index: 1 },
      syntaxes: [
        {
          pattern: DEFAULT_PATTERN,
          description: `Revert Git change at ${VAR_TARGET}.`,
          cheatsheet: "Git revert"
        }
      ],
      examples: [
        {
          command: DEFAULT_COMMAND,
          description: `Reverts the Git change on the line containing the ${TARGET_DESC}.`
        }
      ]
    },
    gitStage: {
      name: "Git stage",
      defaultSpokenForm: "git stage",
      group: { id: "git", index: 2 },
      syntaxes: [
        {
          pattern: DEFAULT_PATTERN,
          description: `Stage Git change at ${VAR_TARGET}.`,
          cheatsheet: "Git stage"
        }
      ],
      examples: [
        {
          command: DEFAULT_COMMAND,
          description: `Stages the Git change on the line containing the ${TARGET_DESC}.`
        }
      ]
    },
    gitUnstage: {
      name: "Git unstage",
      defaultSpokenForm: "git unstage",
      group: { id: "git", index: 3 },
      syntaxes: [
        {
          pattern: DEFAULT_PATTERN,
          description: `Unstage Git change at ${VAR_TARGET}.`,
          cheatsheet: "Git unstage"
        }
      ],
      examples: [
        {
          command: DEFAULT_COMMAND,
          description: `Unstages the Git change on the line containing the ${TARGET_DESC}.`
        }
      ]
    },
    // Group: visual
    flashTargets: {
      name: "Flash target",
      defaultSpokenForm: "flash",
      group: { id: "visual", index: 0 },
      syntaxes: [
        {
          pattern: DEFAULT_PATTERN,
          description: `Flash ${VAR_TARGET}.`,
          cheatsheet: "Flash target"
        }
      ],
      examples: [
        {
          command: DEFAULT_COMMAND,
          description: `Briefly flashes the ${TARGET_DESC}.`
        }
      ]
    },
    highlight: {
      name: "Highlight",
      defaultSpokenForm: "highlight",
      group: { id: "visual", index: 1 },
      syntaxes: [
        {
          pattern: DEFAULT_PATTERN,
          description: `Highlight ${VAR_TARGET}.`,
          cheatsheet: "Highlight"
        }
      ],
      examples: [
        {
          command: DEFAULT_COMMAND,
          description: `Highlights the ${TARGET_DESC}.`
        }
      ]
    },
    // Group: private
    "private.showParseTree": {
      name: "Show parse tree",
      defaultSpokenForm: "parse tree",
      group: { id: "private", index: 0 },
      visibility: "private",
      syntaxes: [
        {
          pattern: DEFAULT_PATTERN,
          description: `Show parse tree for ${VAR_TARGET}.`,
          cheatsheet: "Show parse tree"
        }
      ],
      examples: [
        {
          command: DEFAULT_COMMAND,
          description: `Shows the parse tree for the ${TARGET_DESC}.`
        }
      ]
    },
    parsed: {
      name: "Parsed",
      defaultSpokenForm: "parsed",
      visibility: "private",
      group: { id: "private", index: 1 },
      syntaxes: [],
      examples: []
    },
    "private.getTargets": {
      name: "Get targets",
      defaultSpokenForm: "get targets",
      group: { id: "private", index: 2 },
      visibility: "private",
      syntaxes: [],
      examples: []
    },
    "private.setKeyboardTarget": {
      name: "Set keyboard target",
      defaultSpokenForm: "set keyboard target",
      group: { id: "private", index: 3 },
      visibility: "private",
      syntaxes: [],
      examples: []
    },
    executeCommand: {
      name: "Execute command",
      defaultSpokenForm: "execute command",
      group: { id: "private", index: 4 },
      visibility: "private",
      syntaxes: [],
      examples: []
    },
    editNew: {
      name: "Edit new",
      defaultSpokenForm: "edit new",
      group: { id: "private", index: 5 },
      visibility: "private",
      syntaxes: [],
      examples: []
    },
    getText: {
      name: "Get text",
      defaultSpokenForm: "get text",
      group: { id: "private", index: 6 },
      visibility: "private",
      syntaxes: [],
      examples: []
    },
    replace: {
      name: "Replace",
      defaultSpokenForm: "replace",
      group: { id: "private", index: 7 },
      visibility: "private",
      syntaxes: [],
      examples: []
    },
    wrapWithSnippet: {
      name: "Wrap with snippet",
      defaultSpokenForm: "wrap",
      group: { id: "private", index: 8 },
      visibility: "private",
      syntaxes: [],
      examples: []
    }
  };
  const simpleActionNames = [
    "addSelection",
    "addSelectionAfter",
    "addSelectionBefore",
    "breakLine",
    "clearAndSetSelection",
    "copyToClipboard",
    "cutToClipboard",
    "decrement",
    "deselect",
    "editNewLineAfter",
    "editNewLineBefore",
    "experimental.setInstanceReference",
    "extractVariable",
    "findInDocument",
    "findInWorkspace",
    "flashTargets",
    "foldRegion",
    "followLink",
    "followLinkAside",
    "gitAccept",
    "gitRevert",
    "gitStage",
    "gitUnstage",
    "increment",
    "indentLine",
    "insertCopyAfter",
    "insertCopyBefore",
    "insertEmptyLineAfter",
    "insertEmptyLineBefore",
    "insertEmptyLinesAround",
    "joinLines",
    "outdentLine",
    "randomizeTargets",
    "remove",
    "rename",
    "revealDefinition",
    "revealTypeDefinition",
    "reverseTargets",
    "scrollToBottom",
    "scrollToCenter",
    "scrollToTop",
    "setSelection",
    "setSelectionAfter",
    "setSelectionBefore",
    "showDebugHover",
    "showHover",
    "showQuickFix",
    "showReferences",
    "sortTargets",
    "toggleLineBreakpoint",
    "toggleLineComment",
    "unfoldRegion",
    "private.getTargets",
    "private.setKeyboardTarget",
    "private.showParseTree"
  ];
  const complexActionNames = [
    "callAsFunction",
    "editNew",
    "executeCommand",
    "generateSnippet",
    "getText",
    "highlight",
    "insertSnippet",
    "moveToTarget",
    "pasteFromClipboard",
    "replace",
    "replaceWithTarget",
    "rewrapWithPairedDelimiter",
    "swapTargets",
    "wrapWithPairedDelimiter",
    "wrapWithSnippet",
    "parsed"
  ];
  const actionNames = [
    ...simpleActionNames,
    ...complexActionNames
  ];
  function isDisabledByDefault(...spokenForms) {
    return {
      defaultSpokenForms: spokenForms,
      visibility: "disabledByDefault"
    };
  }
  const simpleModifierReferenceIds = [
    "excludeInterior",
    "toRawSelection",
    "leading",
    "trailing",
    "keepContentFilter",
    "keepEmptyFilter",
    "inferPreviousMark",
    "startOf",
    "endOf",
    "interiorOnly",
    "visible",
    "extendThroughStartOf",
    "extendThroughEndOf",
    "everyScope"
  ];
  const modifierExtraReferenceIds = [
    "first",
    "last",
    "previous",
    "next",
    "forward",
    "backward",
    "ancestor"
  ];
  function getDefaultSpokenForm(reference) {
    const { defaultSpokenForm } = reference;
    if (defaultSpokenForm == null) {
      throw new Error("Reference has no default spoken form");
    }
    const { visibility } = reference;
    if (visibility == null) {
      return defaultSpokenForm;
    }
    return {
      defaultSpokenForms: [defaultSpokenForm],
      visibility
    };
  }
  function getDefaultSpokenFormMap(keys2, references) {
    return Object.fromEntries(
      keys2.map((key) => [key, getDefaultSpokenForm(references[key])])
    );
  }
  function getCompleteDefaultSpokenFormMap(references) {
    return Object.fromEntries(
      Object.entries(references).map(([key, reference]) => [
        key,
        getDefaultSpokenForm(reference)
      ])
    );
  }
  ({
    pairedDelimiter: getCompleteDefaultSpokenFormMap(pairedDelimiterReferences),
    action: getDefaultSpokenFormMap(
      [...actionNames, ...talonSideActionNames],
      actionReferences
    ),
    simpleScopeTypeType: getDefaultSpokenFormMap(
      simpleScopeTypeTypes,
      scopeReferences
    ),
    complexScopeTypeType: {
      glyph: getDefaultSpokenForm(scopeReferences.glyph)
    },
    simpleModifier: getDefaultSpokenFormMap(
      simpleModifierReferenceIds,
      modifierReferences
    ),
    modifierExtra: getDefaultSpokenFormMap(
      modifierExtraReferenceIds,
      modifierExtraReferences
    ),
    hatColor: getCompleteDefaultSpokenFormMap(hatColorReferences),
    hatShape: getCompleteDefaultSpokenFormMap(hatShapeReferences),
    connective: {
      rangeExcludingStart: isDisabledByDefault()
    }
  });
  var ScopeSupportFacetLevel = /* @__PURE__ */ ((ScopeSupportFacetLevel2) => {
    ScopeSupportFacetLevel2[ScopeSupportFacetLevel2["supported"] = 0] = "supported";
    ScopeSupportFacetLevel2[ScopeSupportFacetLevel2["unsupported"] = 1] = "unsupported";
    ScopeSupportFacetLevel2[ScopeSupportFacetLevel2["notApplicable"] = 2] = "notApplicable";
    return ScopeSupportFacetLevel2;
  })(ScopeSupportFacetLevel || {});
  const { supported: supported$u, unsupported: unsupported$d, notApplicable: notApplicable$t } = ScopeSupportFacetLevel;
  const { supported: supported$t, notApplicable: notApplicable$s } = ScopeSupportFacetLevel;
  const { supported: supported$s, notApplicable: notApplicable$r } = ScopeSupportFacetLevel;
  const { supported: supported$r, unsupported: unsupported$c, notApplicable: notApplicable$q } = ScopeSupportFacetLevel;
  const { supported: supported$q, notApplicable: notApplicable$p } = ScopeSupportFacetLevel;
  const { supported: supported$p, unsupported: unsupported$b, notApplicable: notApplicable$o } = ScopeSupportFacetLevel;
  const { supported: supported$o, unsupported: unsupported$a, notApplicable: notApplicable$n } = ScopeSupportFacetLevel;
  const { supported: supported$n, notApplicable: notApplicable$m } = ScopeSupportFacetLevel;
  const { supported: supported$m, unsupported: unsupported$9, notApplicable: notApplicable$l } = ScopeSupportFacetLevel;
  const { supported: supported$l, notApplicable: notApplicable$k } = ScopeSupportFacetLevel;
  const { supported: supported$k, notApplicable: notApplicable$j } = ScopeSupportFacetLevel;
  const { supported: supported$j, unsupported: unsupported$8, notApplicable: notApplicable$i } = ScopeSupportFacetLevel;
  const { supported: supported$i, notApplicable: notApplicable$h } = ScopeSupportFacetLevel;
  const { supported: supported$h, unsupported: unsupported$7, notApplicable: notApplicable$g } = ScopeSupportFacetLevel;
  const { supported: supported$g, notApplicable: notApplicable$f } = ScopeSupportFacetLevel;
  const { supported: supported$f, unsupported: unsupported$6, notApplicable: notApplicable$e } = ScopeSupportFacetLevel;
  const { supported: supported$e, notApplicable: notApplicable$d } = ScopeSupportFacetLevel;
  const { supported: supported$d, notApplicable: notApplicable$c } = ScopeSupportFacetLevel;
  const { supported: supported$c, unsupported: unsupported$5, notApplicable: notApplicable$b } = ScopeSupportFacetLevel;
  const { supported: supported$b, unsupported: unsupported$4, notApplicable: notApplicable$a } = ScopeSupportFacetLevel;
  const { supported: supported$a, unsupported: unsupported$3, notApplicable: notApplicable$9 } = ScopeSupportFacetLevel;
  const { supported: supported$9, unsupported: unsupported$2, notApplicable: notApplicable$8 } = ScopeSupportFacetLevel;
  const { supported: supported$8, notApplicable: notApplicable$7 } = ScopeSupportFacetLevel;
  const { supported: supported$7 } = ScopeSupportFacetLevel;
  const { supported: supported$6, notApplicable: notApplicable$6 } = ScopeSupportFacetLevel;
  const { supported: supported$5, unsupported: unsupported$1, notApplicable: notApplicable$5 } = ScopeSupportFacetLevel;
  const { supported: supported$4, unsupported, notApplicable: notApplicable$4 } = ScopeSupportFacetLevel;
  const { supported: supported$3, notApplicable: notApplicable$3 } = ScopeSupportFacetLevel;
  const { supported: supported$2, notApplicable: notApplicable$2 } = ScopeSupportFacetLevel;
  const { supported: supported$1, notApplicable: notApplicable$1 } = ScopeSupportFacetLevel;
  const { supported, notApplicable } = ScopeSupportFacetLevel;
  class DisabledCustomSpokenFormsError extends Error {
    constructor() {
      super("Custom spoken forms are not currently supported in this ide");
      this.name = "DisabledCustomSpokenFormsError";
    }
  }
  var names = {
    aliceblue: "f0f8ff",
    antiquewhite: "faebd7",
    aqua: "0ff",
    aquamarine: "7fffd4",
    azure: "f0ffff",
    beige: "f5f5dc",
    bisque: "ffe4c4",
    black: "000",
    blanchedalmond: "ffebcd",
    blue: "00f",
    blueviolet: "8a2be2",
    brown: "a52a2a",
    burlywood: "deb887",
    burntsienna: "ea7e5d",
    cadetblue: "5f9ea0",
    chartreuse: "7fff00",
    chocolate: "d2691e",
    coral: "ff7f50",
    cornflowerblue: "6495ed",
    cornsilk: "fff8dc",
    crimson: "dc143c",
    cyan: "0ff",
    darkblue: "00008b",
    darkcyan: "008b8b",
    darkgoldenrod: "b8860b",
    darkgray: "a9a9a9",
    darkgreen: "006400",
    darkgrey: "a9a9a9",
    darkkhaki: "bdb76b",
    darkmagenta: "8b008b",
    darkolivegreen: "556b2f",
    darkorange: "ff8c00",
    darkorchid: "9932cc",
    darkred: "8b0000",
    darksalmon: "e9967a",
    darkseagreen: "8fbc8f",
    darkslateblue: "483d8b",
    darkslategray: "2f4f4f",
    darkslategrey: "2f4f4f",
    darkturquoise: "00ced1",
    darkviolet: "9400d3",
    deeppink: "ff1493",
    deepskyblue: "00bfff",
    dimgray: "696969",
    dimgrey: "696969",
    dodgerblue: "1e90ff",
    firebrick: "b22222",
    floralwhite: "fffaf0",
    forestgreen: "228b22",
    fuchsia: "f0f",
    gainsboro: "dcdcdc",
    ghostwhite: "f8f8ff",
    gold: "ffd700",
    goldenrod: "daa520",
    gray: "808080",
    green: "008000",
    greenyellow: "adff2f",
    grey: "808080",
    honeydew: "f0fff0",
    hotpink: "ff69b4",
    indianred: "cd5c5c",
    indigo: "4b0082",
    ivory: "fffff0",
    khaki: "f0e68c",
    lavender: "e6e6fa",
    lavenderblush: "fff0f5",
    lawngreen: "7cfc00",
    lemonchiffon: "fffacd",
    lightblue: "add8e6",
    lightcoral: "f08080",
    lightcyan: "e0ffff",
    lightgoldenrodyellow: "fafad2",
    lightgray: "d3d3d3",
    lightgreen: "90ee90",
    lightgrey: "d3d3d3",
    lightpink: "ffb6c1",
    lightsalmon: "ffa07a",
    lightseagreen: "20b2aa",
    lightskyblue: "87cefa",
    lightslategray: "789",
    lightslategrey: "789",
    lightsteelblue: "b0c4de",
    lightyellow: "ffffe0",
    lime: "0f0",
    limegreen: "32cd32",
    linen: "faf0e6",
    magenta: "f0f",
    maroon: "800000",
    mediumaquamarine: "66cdaa",
    mediumblue: "0000cd",
    mediumorchid: "ba55d3",
    mediumpurple: "9370db",
    mediumseagreen: "3cb371",
    mediumslateblue: "7b68ee",
    mediumspringgreen: "00fa9a",
    mediumturquoise: "48d1cc",
    mediumvioletred: "c71585",
    midnightblue: "191970",
    mintcream: "f5fffa",
    mistyrose: "ffe4e1",
    moccasin: "ffe4b5",
    navajowhite: "ffdead",
    navy: "000080",
    oldlace: "fdf5e6",
    olive: "808000",
    olivedrab: "6b8e23",
    orange: "ffa500",
    orangered: "ff4500",
    orchid: "da70d6",
    palegoldenrod: "eee8aa",
    palegreen: "98fb98",
    paleturquoise: "afeeee",
    palevioletred: "db7093",
    papayawhip: "ffefd5",
    peachpuff: "ffdab9",
    peru: "cd853f",
    pink: "ffc0cb",
    plum: "dda0dd",
    powderblue: "b0e0e6",
    purple: "800080",
    rebeccapurple: "663399",
    red: "f00",
    rosybrown: "bc8f8f",
    royalblue: "4169e1",
    saddlebrown: "8b4513",
    salmon: "fa8072",
    sandybrown: "f4a460",
    seagreen: "2e8b57",
    seashell: "fff5ee",
    sienna: "a0522d",
    silver: "c0c0c0",
    skyblue: "87ceeb",
    slateblue: "6a5acd",
    slategray: "708090",
    slategrey: "708090",
    snow: "fffafa",
    springgreen: "00ff7f",
    steelblue: "4682b4",
    tan: "d2b48c",
    teal: "008080",
    thistle: "d8bfd8",
    tomato: "ff6347",
    turquoise: "40e0d0",
    violet: "ee82ee",
    wheat: "f5deb3",
    white: "fff",
    whitesmoke: "f5f5f5",
    yellow: "ff0",
    yellowgreen: "9acd32"
  };
  flip(names);
  function flip(o2) {
    var flipped = {};
    for (var i2 in o2) {
      if (o2.hasOwnProperty(i2)) {
        flipped[o2[i2]] = i2;
      }
    }
    return flipped;
  }
  class CompositeKeyMap {
    /**
     *
     * @param hashFunction A function that maps from a key to a list whose entries can be converted to string
     */
    constructor(hashFunction) {
      this.hashFunction = hashFunction;
    }
    hashFunction;
    map = /* @__PURE__ */ new Map();
    hash(key) {
      return this.hashFunction(key).join("\0");
    }
    set(key, item) {
      this.map.set(this.hash(key), item);
      return this;
    }
    has(key) {
      return this.map.has(this.hash(key));
    }
    get(key) {
      return this.map.get(this.hash(key));
    }
    delete(key) {
      this.map.delete(this.hash(key));
      return this;
    }
    clear() {
      this.map.clear();
      return this;
    }
  }
  class DefaultMap extends Map {
    /**
     * @param getDefaultValue A function that returns the default value for a given key
     */
    constructor(getDefaultValue) {
      super();
      this.getDefaultValue = getDefaultValue;
    }
    getDefaultValue;
    get(key) {
      const currentValue = super.get(key);
      if (currentValue != null) {
        return currentValue;
      }
      const value = this.getDefaultValue(key);
      this.set(key, value);
      return value;
    }
  }
  class DisabledTalonSpokenForms {
    getSpokenForms() {
      throw new DisabledCustomSpokenFormsError();
    }
    onDidChange() {
      return {
        dispose: () => {
        }
      };
    }
  }
  const asciiRange = (start, end) => Array.from(
    { length: end - start + 1 },
    (_2, i2) => String.fromCodePoint(start + i2)
  );
  const DEFAULT_GRAPHEMES = [
    // a–z
    ...asciiRange(97, 122),
    // 0–9
    ...asciiRange(48, 57),
    "!",
    "#",
    "$",
    "%",
    "&",
    "'",
    "(",
    ")",
    "*",
    "+",
    ",",
    "-",
    ".",
    "/",
    ":",
    ";",
    "<",
    "=",
    ">",
    "?",
    "@",
    "[",
    "\\",
    "]",
    "^",
    "_",
    "`",
    "{",
    "|",
    "}",
    "~",
    "£",
    '"'
  ];
  const UNKNOWN = "[unk]";
  const GRAPHEME_SPLIT_REGEX = new RegExp("\\p{L}\\p{M}*|[\\p{N}\\p{P}\\p{S}]", "gu");
  class TokenGraphemeSplitter {
    constructor(ide2, talonSpokenForms) {
      this.ide = ide2;
      this.talonSpokenForms = talonSpokenForms;
      ide2.disposeOnExit(this);
      this.updateGraphemes = this.updateGraphemes.bind(this);
      this.getTokenGraphemes = this.getTokenGraphemes.bind(this);
      this.ready = this.updateGraphemes();
      this.disposables.push(talonSpokenForms.onDidChange(this.updateGraphemes));
    }
    ide;
    talonSpokenForms;
    disposables = [];
    algorithmChangeNotifier = new Notifier();
    graphemes = new Set(DEFAULT_GRAPHEMES);
    updateGeneration = 0;
    ready;
    async updateGraphemes() {
      const generation = ++this.updateGeneration;
      const customGraphemes = await this.getCustomGraphemes();
      if (generation !== this.updateGeneration) {
        return;
      }
      const graphemes = /* @__PURE__ */ new Set([...DEFAULT_GRAPHEMES, ...customGraphemes]);
      if (!isEqual(this.graphemes, graphemes)) {
        this.graphemes = graphemes;
        this.algorithmChangeNotifier.notifyListeners();
      }
    }
    async getCustomGraphemes() {
      try {
        const spokenForms = await this.talonSpokenForms.getSpokenForms();
        return spokenForms.spokenForms.filter((s2) => s2.type === "grapheme").map((s2) => s2.id.normalize("NFC"));
      } catch {
        return [];
      }
    }
    /**
     * Splits {@link token} into a list of graphemes, normalised as per
     * {@link normalizeGrapheme}.
     * @param token The token to split
     * @returns A list of normalised graphemes in {@link token}
     */
    getTokenGraphemes = (token) => matchAll(token, GRAPHEME_SPLIT_REGEX, (match) => ({
      text: this.normalizeGrapheme(match[0]),
      tokenStartOffset: match.index,
      tokenEndOffset: match.index + match[0].length
    }));
    /**
     * Normalizes {@link rawGraphemeText} using the default graphemes and the
     * graphemes exported by Talon. Proceeds as follows:
     *
     * 1. Runs text through Unicode NFC normalization to ensure that characters
     *    that look identical are handled the same (eg whether they use combining
     *    mark or single codepoint for diacritics).
     * 2. If the grapheme is a known grapheme, returns it.
     * 3. Converts the grapheme to lowercase and returns it if it is known.
     * 4. Strips diacritics and returns the resulting grapheme if it is known.
     * 5. Returns {@link UNKNOWN} if none of these forms is known, so that the
     *    grapheme can be referred to using "special", "red special", etc.
     *
     * @param rawGraphemeText The raw grapheme text to normalise
     * @returns The normalised grapheme
     */
    normalizeGrapheme(rawGraphemeText) {
      let returnValue = rawGraphemeText.normalize("NFC");
      if (this.graphemes.has(returnValue)) {
        return returnValue;
      }
      returnValue = returnValue.toLowerCase();
      if (this.graphemes.has(returnValue)) {
        return returnValue;
      }
      returnValue = deburr(returnValue);
      if (this.graphemes.has(returnValue)) {
        return returnValue;
      }
      return UNKNOWN;
    }
    /**
     * Register to be notified when the graphing splitting algorithm changes, for example if
     * the user changes the setting to enable preserving case
     * @param listener A function to be called when graphing splitting algorithm changes
     * @returns A function that can be called to unsubscribe from notifications
     */
    registerAlgorithmChangeListener = this.algorithmChangeNotifier.registerListener;
    dispose() {
      for (const disposable of this.disposables) {
        disposable.dispose();
      }
    }
  }
  const REPEATABLE_SYMBOLS = [
    "-",
    "+",
    "*",
    "/",
    "=",
    "<",
    ">",
    "_",
    "#",
    ".",
    "|",
    "&",
    ":"
  ];
  const FIXED_TOKENS = [
    "!==",
    "!=",
    "+=",
    "-=",
    "*=",
    "/=",
    "%=",
    "<=",
    ">=",
    "=>",
    "->",
    "??",
    '"""',
    "```",
    "/*",
    "*/",
    "<!--",
    "-->"
  ];
  const IDENTIFIER_WORD_REGEXES = [
    String.raw`\p{L}`,
    String.raw`\p{M}`,
    String.raw`\p{N}`
  ];
  const SINGLE_SYMBOLS_REGEX = String.raw`[^\s\w]`;
  const NUMBERS_REGEX = String.raw`(?<![.\d])\d+\.\d+(?![.\d])`;
  function generateMatcher(languageComponents) {
    const {
      fixedTokens,
      repeatableSymbols,
      identifierWordRegexes,
      identifierWordDelimiters,
      numbersRegex,
      singleSymbolsRegex
    } = languageComponents;
    const repeatableSymbolsRegex = repeatableSymbols.map(escapeRegExp).map((s2) => `${s2}+`).join("|");
    const fixedTokensRegex = fixedTokens.map(escapeRegExp).join("|");
    const identifierComponents = identifierWordRegexes.concat(
      identifierWordDelimiters.map(escapeRegExp)
    );
    const identifiersRegex = `(${identifierComponents.join("|")})+`;
    const wordRegex = `(${identifierWordRegexes.join("|")})+`;
    const regex = [
      fixedTokensRegex,
      numbersRegex,
      identifiersRegex,
      repeatableSymbolsRegex,
      singleSymbolsRegex
    ].join("|");
    return {
      identifierMatcher: new RegExp(identifiersRegex, "gu"),
      wordMatcher: new RegExp(wordRegex, "gu"),
      tokenMatcher: new RegExp(regex, "gu")
    };
  }
  const matchers = /* @__PURE__ */ new Map();
  function getMatcher(ide2, languageId) {
    const wordSeparators = ide2.configuration.getOwnConfiguration(
      "wordSeparators",
      {
        languageId
      }
    );
    const key = wordSeparators.join("\0");
    if (!matchers.has(key)) {
      const components = {
        fixedTokens: FIXED_TOKENS,
        repeatableSymbols: REPEATABLE_SYMBOLS,
        identifierWordRegexes: IDENTIFIER_WORD_REGEXES,
        identifierWordDelimiters: wordSeparators,
        numbersRegex: NUMBERS_REGEX,
        singleSymbolsRegex: SINGLE_SYMBOLS_REGEX
      };
      matchers.set(key, generateMatcher(components));
    }
    return matchers.get(key);
  }
  function tokenize(ide2, text, languageId, mapfn) {
    const matcher = getMatcher(ide2, languageId);
    return matchAll(text, matcher.tokenMatcher, mapfn);
  }
  const CAMEL_REGEX = new RegExp("\\p{Lu}?\\p{Ll}+|\\p{Lu}+(?!\\p{Ll})|\\p{N}+", "gu");
  class WordTokenizer {
    wordRegex;
    constructor(ide2, languageId) {
      this.wordRegex = getMatcher(ide2, languageId).wordMatcher;
    }
    splitIdentifier(text) {
      const wordMatches = matchText(text, this.wordRegex);
      if (wordMatches.length === 1) {
        return matchText(text, CAMEL_REGEX);
      }
      return wordMatches;
    }
  }
  const negativePenalty = ({ penalty }) => -penalty;
  const avoidFirstLetter = ({ isFirstLetter }) => isFirstLetter ? -1 : 0;
  function hatOldTokenRank(hatOldTokenRanks) {
    return ({ grapheme: { text: grapheme }, style }) => {
      const hatOldTokenRank2 = hatOldTokenRanks.get({
        grapheme,
        hatStyle: style
      });
      return hatOldTokenRank2 == null ? Infinity : -hatOldTokenRank2;
    };
  }
  function minimumTokenRankContainingGrapheme(tokenRank, graphemeTokenRanks) {
    const coreMetric = memoize((graphemeText) => {
      return min(graphemeTokenRanks[graphemeText].filter((r2) => r2 > tokenRank)) ?? Infinity;
    });
    return ({ grapheme: { text } }) => coreMetric(text);
  }
  function isOldTokenHat(oldTokenHat) {
    return (hat) => hat.grapheme.text === oldTokenHat?.grapheme && hat.style === oldTokenHat?.hatStyle ? 1 : 0;
  }
  function penaltyEquivalenceClass(hatStability) {
    switch (hatStability) {
      case HatStability.greedy:
        return ({ penalty }) => -penalty;
      case HatStability.balanced:
        return ({ penalty }) => -(penalty < 2 ? 0 : 1);
      case HatStability.stable:
        return (_2) => 0;
    }
  }
  function maxByFirstDiffering(arr, fns) {
    if (arr.length === 0) {
      return void 0;
    }
    let remainingValues = arr;
    for (const fn of fns) {
      if (remainingValues.length === 1) {
        return remainingValues[0];
      }
      remainingValues = maxByAllowingTies(remainingValues, fn);
    }
    return remainingValues[0];
  }
  function maxByAllowingTies(arr, fn) {
    let best = -Infinity;
    const keep = [];
    for (const item of arr) {
      const value = fn(item);
      if (value < best) {
        continue;
      }
      if (value > best) {
        best = value;
        keep.length = 0;
      }
      keep.push(item);
    }
    return keep;
  }
  function chooseTokenHat({ hatOldTokenRanks, graphemeTokenRanks }, hatStability, tokenRank, forcedTokenHat, oldTokenHat, candidates) {
    return maxByFirstDiffering(candidates, [
      // Use forced hat
      isOldTokenHat(forcedTokenHat),
      // Discard any hats that are sufficiently worse than the best hat that we
      // wouldn't use them even if they were our old hat
      penaltyEquivalenceClass(hatStability),
      // Use our old hat if it's still in the running
      isOldTokenHat(oldTokenHat),
      // Use a free hat if possible; if not, steal the hat of the token with
      // lowest rank
      hatOldTokenRank(hatOldTokenRanks),
      // Narrow to the hats with the lowest penalty
      negativePenalty,
      // Avoid the first grapheme of the token if possible
      avoidFirstLetter,
      // Prefer hats that sit on a grapheme that doesn't appear in any highly
      // ranked token
      minimumTokenRankContainingGrapheme(tokenRank, graphemeTokenRanks)
    ]);
  }
  function getHatRankingContext(tokens, oldTokenHatMap, tokenGraphemeSplitter) {
    const graphemeTokenRanks = {};
    const hatOldTokenRanks = new CompositeKeyMap(({ grapheme, hatStyle }) => [grapheme, hatStyle]);
    for (const { token, rank } of tokens) {
      const existingTokenHat = oldTokenHatMap.get(token);
      if (existingTokenHat != null) {
        hatOldTokenRanks.set(existingTokenHat, rank);
      }
      const graphemes = tokenGraphemeSplitter.getTokenGraphemes(token.text);
      for (const grapheme of graphemes) {
        let tokenRanksForGrapheme;
        if (grapheme.text in graphemeTokenRanks) {
          tokenRanksForGrapheme = graphemeTokenRanks[grapheme.text];
        } else {
          tokenRanksForGrapheme = [];
          graphemeTokenRanks[grapheme.text] = tokenRanksForGrapheme;
        }
        tokenRanksForGrapheme.push(rank);
      }
    }
    return {
      hatOldTokenRanks,
      graphemeTokenRanks
    };
  }
  function getDisplayLineMap(editor, extraLines = []) {
    const lines = uniq([
      ...extraLines,
      ...editor.visibleRanges.flatMap(
        (visibleRange) => range(visibleRange.start.line, visibleRange.end.line + 1)
      )
    ]);
    lines.sort((a2, b2) => a2 - b2);
    return new Map(lines.map((value, index) => [value, index]));
  }
  function getTokenComparator(selectionDisplayLine, selectionCharacterIndex) {
    return (token1, token2) => {
      const token1LineDiff = Math.abs(token1.displayLine - selectionDisplayLine);
      const token2LineDiff = Math.abs(token2.displayLine - selectionDisplayLine);
      if (token1LineDiff < token2LineDiff) {
        return -1;
      }
      if (token1LineDiff > token2LineDiff) {
        return 1;
      }
      const token1CharacterDiff = Math.abs(
        token1.range.start.character - selectionCharacterIndex
      );
      const token2CharacterDiff = Math.abs(
        token2.range.start.character - selectionCharacterIndex
      );
      return token1CharacterDiff - token2CharacterDiff;
    };
  }
  function getTokensInRange(ide2, editor, range2) {
    const languageId = editor.document.languageId;
    const text = editor.document.getText(range2);
    const rangeOffset = editor.document.offsetAt(range2.start);
    return tokenize(ide2, text, languageId, (match) => {
      const startOffset = rangeOffset + match.index;
      const endOffset = rangeOffset + match.index + match[0].length;
      const range22 = new Range(
        editor.document.positionAt(startOffset),
        editor.document.positionAt(endOffset)
      );
      return {
        editor,
        text: match[0],
        range: range22,
        offsets: { start: startOffset, end: endOffset }
      };
    });
  }
  function getRankedTokens(ide2, activeTextEditor, visibleTextEditors, forcedHatMap, shared) {
    const editors = getRankedEditors(
      activeTextEditor,
      visibleTextEditors
    );
    const perEditor = editors.map((editor) => {
      const referencePosition = editor.selections[0].active;
      const displayLineMap = getDisplayLineMap(editor, [referencePosition.line]);
      const tokens2 = editor.visibleRanges.flatMap(
        (range2) => getTokensInRange(ide2, editor, range2).map((partialToken) => ({
          ...partialToken,
          displayLine: displayLineMap.get(partialToken.range.start.line)
        }))
      );
      tokens2.sort(
        getTokenComparator(
          displayLineMap.get(referencePosition.line),
          referencePosition.character
        )
      );
      return { editor, tokens: tokens2 };
    });
    const tokens = [];
    let sharedDone = false;
    for (const { editor, tokens: own2 } of perEditor) {
      if (shared == null || !shared.editors.includes(editor)) {
        tokens.push(...own2);
      } else if (!sharedDone) {
        sharedDone = true;
        tokens.push(
          ...perEditor.filter((other) => shared.editors.includes(other.editor)).flatMap((other) => other.tokens).sort(shared.compare)
        );
      }
    }
    return tokens.map((token, index) => ({
      token,
      rank: -index
    }));
  }
  function getRankedEditors(activeTextEditor, visibleTextEditors) {
    let editors;
    if (activeTextEditor == null) {
      editors = visibleTextEditors;
    } else {
      editors = [
        activeTextEditor,
        ...visibleTextEditors.filter((editor) => editor !== activeTextEditor)
      ];
    }
    return editors;
  }
  function allocateHats({
    ide: ide2,
    tokenGraphemeSplitter,
    enabledHatStyles,
    forceTokenHats,
    oldTokenHats,
    hatStability,
    activeTextEditor,
    visibleTextEditors,
    sharedRanking,
    allowStyle
  }) {
    const forcedHatMap = void 0;
    const tokenOldHatMap = getTokenOldHatMap(oldTokenHats);
    const rankedTokens = getRankedTokens(
      ide2,
      activeTextEditor,
      visibleTextEditors,
      forcedHatMap,
      sharedRanking
    );
    const context = getHatRankingContext(
      rankedTokens,
      tokenOldHatMap,
      tokenGraphemeSplitter
    );
    const enabledHatStyleNames = Object.keys(enabledHatStyles);
    const graphemeRemainingHatCandidates = new DefaultMap(
      () => [...enabledHatStyleNames]
    );
    return rankedTokens.map(({ token, rank: tokenRank }) => {
      const tokenRemainingHatCandidates = getTokenRemainingHatCandidates(
        ide2,
        tokenGraphemeSplitter,
        token,
        graphemeRemainingHatCandidates,
        enabledHatStyles,
        allowStyle
      );
      const chosenHat = chooseTokenHat(
        context,
        hatStability,
        tokenRank,
        forcedHatMap?.get(token),
        tokenOldHatMap.get(token),
        tokenRemainingHatCandidates
      );
      if (chosenHat == null) {
        return void 0;
      }
      graphemeRemainingHatCandidates.set(
        chosenHat.grapheme.text,
        graphemeRemainingHatCandidates.get(chosenHat.grapheme.text).filter((style) => style !== chosenHat.style)
      );
      return constructHatRangeDescriptor(token, chosenHat);
    }).filter((value) => value != null);
  }
  function getTokenOldHatMap(oldTokenHats) {
    const tokenOldHatMap = new CompositeKeyMap(
      ({ editor, offsets }) => [editor.id, offsets.start, offsets.end]
    );
    for (const descriptor of oldTokenHats) {
      tokenOldHatMap.set(descriptor.token, descriptor);
    }
    return tokenOldHatMap;
  }
  function getTokenRemainingHatCandidates(ide2, tokenGraphemeSplitter, token, graphemeRemainingHatCandidates, enabledHatStyles, allowStyle) {
    const candidates = [];
    const graphemes = tokenGraphemeSplitter.getTokenGraphemes(token.text);
    const firstLetterOffsets = new Set(
      new WordTokenizer(ide2, token.editor.document.languageId).splitIdentifier(token.text).map((word) => word.index)
    );
    for (const grapheme of graphemes) {
      const isFirstLetter = firstLetterOffsets.has(grapheme.tokenStartOffset);
      for (const style of graphemeRemainingHatCandidates.get(grapheme.text)) {
        if (allowStyle && !allowStyle(token, style)) continue;
        candidates.push({
          grapheme,
          style,
          penalty: enabledHatStyles[style].penalty,
          isFirstLetter
        });
      }
    }
    return candidates;
  }
  function constructHatRangeDescriptor(token, chosenHat) {
    return {
      hatStyle: chosenHat.style,
      grapheme: chosenHat.grapheme.text,
      token,
      hatRange: new Range(
        token.range.start.translate(
          void 0,
          chosenHat.grapheme.tokenStartOffset
        ),
        token.range.start.translate(void 0, chosenHat.grapheme.tokenEndOffset)
      )
    };
  }
  class WindowDocument {
    constructor(lines, languageId = "plaintext", id = "window") {
      this.lines = lines;
      this.languageId = languageId;
      this.uri = u.parse(`infinitary://${id.replace(":", "/")}`);
      this.filename = id;
      let next = 0;
      this.starts = lines.map((line) => {
        const start = next;
        next += line.text.length + 1;
        return start;
      });
      this.length = Math.max(next - 1, 0);
      let hash = 0;
      if (languageId !== "plaintext")
        for (const line of lines)
          for (let at = 0; at <= line.text.length; at++)
            hash = Math.imul(hash, 31) + (line.text.charCodeAt(at) || 10) | 0;
      this.version = hash;
    }
    lines;
    languageId;
    uri;
    filename;
    eol = "LF";
    /** The words as a version number: the engine's tree-sitter cache is keyed by it, so changed code is read again. */
    version;
    /** Where each line starts in `getText()`. */
    starts;
    length;
    get lineCount() {
      return this.lines.length;
    }
    get range() {
      const last = Math.max(this.lines.length - 1, 0);
      return new Range(0, 0, last, this.lines[last]?.text.length ?? 0);
    }
    lineAt(lineOrPosition) {
      const index = typeof lineOrPosition === "number" ? lineOrPosition : lineOrPosition.line;
      const clamped = Math.min(Math.max(index, 0), Math.max(this.lines.length - 1, 0));
      const last = clamped === this.lines.length - 1;
      return new InMemoryTextLine(
        clamped,
        this.starts[clamped] ?? 0,
        this.lines[clamped]?.text ?? "",
        last ? void 0 : "\n"
      );
    }
    offsetAt({ line, character }) {
      if (line < 0) return 0;
      const start = this.starts[line];
      if (start === void 0) return this.length;
      return start + Math.min(Math.max(character, 0), this.lines[line]?.text.length ?? 0);
    }
    positionAt(offset2) {
      const inText = Math.min(Math.max(offset2, 0), this.length);
      const line = Math.max(
        this.starts.findLastIndex((start) => start <= inText),
        0
      );
      return new Position(line, inText - (this.starts[line] ?? 0));
    }
    getText(range2) {
      if (!range2) return this.lines.map((line) => line.text).join("\n");
      const out = [];
      for (let at = range2.start.line; at <= range2.end.line; at++) {
        const text = this.lines[at]?.text ?? "";
        out.push(
          text.slice(
            at === range2.start.line ? range2.start.character : 0,
            at === range2.end.line ? range2.end.character : text.length
          )
        );
      }
      return out.join("\n");
    }
  }
  const KEPT_SLOTS = 2e4;
  let slots = /* @__PURE__ */ new Map();
  let nextSlot = 0;
  let previous = [];
  let previousLines = [];
  let previousSlots = [];
  function forgetAll() {
    slots = /* @__PURE__ */ new Map();
    nextSlot = 0;
    previous = [];
    previousLines = [];
    previousSlots = [];
  }
  function slotsOf(lines) {
    if (slots.size > KEPT_SLOTS) forgetAll();
    const seen = /* @__PURE__ */ new Map();
    return lines.map((line) => {
      const nth = seen.get(line.text) ?? 0;
      seen.set(line.text, nth + 1);
      const key = `${nth}\0${line.text}`;
      const known = slots.get(key);
      if (known !== void 0) return known;
      const slot = nextSlot++;
      slots.set(key, slot);
      return slot;
    });
  }
  function settings(raw) {
    let value = null;
    try {
      value = JSON.parse(raw);
    } catch {
      value = null;
    }
    const parsed = hatsSettingsSchema.safeParse(value);
    return JSON.stringify(parsed.success ? parsed.data : DEFAULT_HATS);
  }
  const ide = new FakeIDE();
  const splitter = new TokenGraphemeSplitter(ide, new DisabledTalonSpokenForms());
  class PhoneEditor {
    id = "phone";
    isActive = true;
    options = { insertSpaces: true, tabSize: 4 };
    document;
    visibleRanges;
    lines;
    slots;
    /** Hats are ranked from a cursor on the line nearest the focused control, as in the window. */
    selections;
    constructor(lines, slots2, nearest) {
      this.lines = lines;
      this.slots = slots2;
      this.document = new WindowDocument(lines);
      this.visibleRanges = lines.map(
        (line, index) => new Range(new Position(index, 0), new Position(index, line.text.length))
      );
      this.selections = [new Selection(nearest, 0, nearest, 0)];
    }
    isEqual(other) {
      return other.id === this.id;
    }
  }
  const wordsOf = (text) => text.split(/\s+/).filter((word) => word !== "");
  function carried(hats, before, slots2, editor) {
    const lines = editor.lines;
    const lineOf = new Map(editor.slots.map((slot, line) => [slot, line]));
    const then = new Set(slots2);
    const pairs = /* @__PURE__ */ new Map();
    const taken = /* @__PURE__ */ new Set();
    const candidates = [];
    for (const [from, was] of before.entries()) {
      if (lineOf.has(slots2[from] ?? -1)) continue;
      const oldWords = wordsOf(was.text);
      for (const [to, line] of lines.entries()) {
        if (then.has(editor.slots[to] ?? -1)) continue;
        const words = new Set(wordsOf(line.text));
        const shared = oldWords.filter((word) => words.has(word)).length;
        if (shared * 2 > Math.max(oldWords.length, words.size)) candidates.push({ from, to, shared });
      }
    }
    for (const { from, to } of candidates.sort((a2, b2) => b2.shared - a2.shared)) {
      if (pairs.has(from) || taken.has(to)) continue;
      pairs.set(from, to);
      taken.add(to);
    }
    const document = editor.document;
    const kept = [];
    for (const hat of hats) {
      const from = hat.token.range.start.line;
      const moved = movedTo(hat, before[from], {
        same: lineOf.get(slots2[from] ?? -1),
        paired: pairs.get(from),
        lines
      });
      if (!moved) continue;
      const { to, character } = moved;
      const start = new Position(to, character);
      const end = new Position(to, character + hat.token.text.length);
      const at = character + hat.hatRange.start.character - hat.token.range.start.character;
      kept.push({
        ...hat,
        token: {
          editor,
          text: hat.token.text,
          range: new Range(start, end),
          offsets: { start: document.offsetAt(start), end: document.offsetAt(end) }
        },
        hatRange: new Range(new Position(to, at), new Position(to, at + hat.grapheme.length))
      });
    }
    return kept;
  }
  function movedTo(hat, was, now) {
    const from = hat.token.range.start.character;
    if (now.same !== void 0) return { to: now.same, character: from };
    if (now.paired === void 0 || !was) return null;
    const nth = occurrences(was.text, hat.token.text).indexOf(from);
    const character = occurrences(now.lines[now.paired]?.text ?? "", hat.token.text)[nth];
    if (nth < 0 || character === void 0) return null;
    return { to: now.paired, character };
  }
  function occurrences(text, token) {
    const found = [];
    for (let at = text.indexOf(token); at >= 0 && token !== ""; at = text.indexOf(token, at + 1)) found.push(at);
    return found;
  }
  function allocate(input) {
    const { lines, row, at } = JSON.parse(input);
    if (lines.length === 0) {
      previous = [];
      previousLines = [];
      previousSlots = [];
      return "[]";
    }
    const distanceTo = (line) => (line.left - at.x) ** 2 + (line.top - at.y) ** 2;
    const nearest = lines.reduce(
      (best, line, index) => distanceTo(line) < distanceTo(lines[best] ?? line) ? index : best,
      0
    );
    const editor = new PhoneEditor(lines, slotsOf(lines), nearest);
    const kept = carried(previous, previousLines, previousSlots, editor);
    previousLines = lines;
    previousSlots = editor.slots;
    previous = allocateHats({
      ide,
      tokenGraphemeSplitter: splitter,
      enabledHatStyles: hatStyleMap(row),
      forceTokenHats: void 0,
      oldTokenHats: kept,
      hatStability: HatStability.balanced,
      activeTextEditor: editor,
      visibleTextEditors: [editor]
    });
    const hats = [];
    for (const hat of previous) {
      if (hat.grapheme === UNKNOWN) continue;
      const style = parseHatStyle(hat.hatStyle);
      hats.push({
        line: hat.hatRange.start.line,
        start: hat.token.range.start.character,
        end: hat.token.range.end.character,
        at: hat.hatRange.start.character,
        style: hat.hatStyle,
        color: style?.color ?? "default",
        shape: style?.shape ?? "default",
        grapheme: hat.grapheme,
        word: hat.token.text,
        keys: hatStyleKeys(hat.hatStyle) + hat.grapheme
      });
    }
    return JSON.stringify(hats);
  }
  function forget() {
    forgetAll();
  }
  function step(input) {
    const { taking, press, hats } = JSON.parse(input);
    const named = hats.map((hat, index) => ({ ...hat, index }));
    const next = hatModeStep(taking, press, named);
    switch (next.kind) {
      case "hat":
        return JSON.stringify({
          kind: "hat",
          index: next.hat.index,
          action: next.action,
          writes: hatWrites(next.action)
        });
      case "none":
        return JSON.stringify({ kind: "none", taking: next.taking, notice: hatsNoHat({ keys: next.keys }) });
      default:
        return JSON.stringify(next);
    }
  }
  function measure(input) {
    const { fontPx, row } = JSON.parse(input);
    return JSON.stringify({
      size: hatSize(fontPx * 0.45, row.sizeAdjustment),
      lift: hatLift(fontPx, row.verticalOffset)
    });
  }
  function status(input) {
    const { action, row } = JSON.parse(input);
    return JSON.stringify({
      line: hatsModeLine({ action: HAT_ACTION_WORDS[action]() }),
      legend: hatLegend(row).map((item) => ({ keys: `⇧${item.keys}`, word: item.word }))
    });
  }
  const NOTICES = {
    notEditable: hatsNotEditable,
    wordMoved: hatsWordMoved,
    noTextBox: hatsNoTextBox,
    nothingToFollow: hatsNothingToFollow,
    copyFailed: hatsCopyFailed,
    hidden: refuseHatsAreHidden,
    off: refuseCursorlessIsOff,
    onlyLit: hatsPhoneOnlyLit
  };
  function notice(name) {
    const words = NOTICES[name];
    return words ? words() : "";
  }
  const language = setCurrentLanguage;
  exports.allocate = allocate;
  exports.forget = forget;
  exports.language = language;
  exports.measure = measure;
  exports.notice = notice;
  exports.settings = settings;
  exports.status = status;
  exports.step = step;
  Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });
  return exports;
})({});
