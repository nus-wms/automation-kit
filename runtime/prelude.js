(function (host) {
  'use strict';

  // Taken before the snippet runs, which may replace any global or prototype method.
  const stringify = JSON.stringify;
  const parse = JSON.parse;
  const hasOwn = Object.hasOwn;
  const keysOf = Object.keys;
  const freeze = Object.freeze;
  const createObject = Object.create;
  const defineProperty = Object.defineProperty;
  const describe = Object.getOwnPropertyDescriptor;
  const isArray = Array.isArray;
  const toText = String;
  const NativeError = Error;
  const NativeTypeError = TypeError;
  const NativeProxy = Proxy;
  const isFiniteNumber = Number.isFinite;

  const setup = parse(host('setup', ''));
  const MAX_LANGUAGE_LENGTH = setup.maxLanguageLength;

  const event = setup.event;
  const notInEvent = (path) => new NativeError('Field "' + toText(path) + '" is not in this event');
  if (setup.reads) {
    // WMS reads the fields during the run: the host answers each path, from the job's own event or from one read.
    defineProperty(event, 'get', {
      value: function get(path) {
        const answer = parse(host('field', typeof path === 'string' ? path : ''));
        if (hasOwn(answer, 'value')) return answer.value;
        if (hasOwn(answer, 'error')) throw new NativeError(answer.error);
        throw notInEvent(path);
      },
    });
    defineProperty(event, 'language', {
      value: function language(code) {
        if (typeof code !== 'string' || code.length < 1 || code.length > MAX_LANGUAGE_LENGTH) {
          throw new NativeTypeError('event.language takes a language code: a string of 1 to ' + MAX_LANGUAGE_LENGTH + ' characters');
        }
        const refused = host('language', code);
        if (refused !== '') throw new NativeError(refused);
      },
    });
  } else {
    const fields = event.fields || {};
    defineProperty(event, 'get', {
      value: function get(path) {
        if (typeof path !== 'string' || !hasOwn(fields, path)) throw notInEvent(path);
        return fields[path];
      },
    });
  }

  const deepFreeze = (value) => {
    if (value !== null && typeof value === 'object') {
      const keys = keysOf(value);
      for (let i = 0; i < keys.length; i++) deepFreeze(value[keys[i]]);
      freeze(value);
    }
    return value;
  };
  const quoted = (key) => '"' + toText(key) + '"';
  const lookup = (map, key, missing) => {
    if (typeof key !== 'string' || !hasOwn(map, key)) throw new NativeError(missing(key));
    return map[key];
  };

  const printInput = (given) => {
    const fields = deepFreeze(given.fields);
    const labels = deepFreeze(given.labels);
    const NOT_IN_INPUT = " is not in this print's input";
    const rowsOf = (code, rows) => {
      const notInRows = ' is not in the rows of list ' + quoted(code);
      const list = [];
      for (let i = 0; i < rows.length; i++) {
        const rowFields = deepFreeze(rows[i].fields);
        const rowLabels = deepFreeze(rows[i].labels);
        list[i] = freeze({
          field: freeze((path) => lookup(rowFields, path, (p) => 'Field ' + quoted(p) + notInRows)),
          label: freeze((path) => lookup(rowLabels, path, (p) => 'Label of ' + quoted(p) + notInRows)),
        });
      }
      return freeze(list);
    };
    const lists = createObject(null);
    const codes = keysOf(given.lists);
    for (let i = 0; i < codes.length; i++) lists[codes[i]] = rowsOf(codes[i], given.lists[codes[i]]);
    return freeze({
      get: freeze((path) => lookup(fields, path, (p) => 'Field ' + quoted(p) + NOT_IN_INPUT)),
      label: freeze((path) => lookup(labels, path, (p) => 'Label of ' + quoted(p) + NOT_IN_INPUT)),
      rows: freeze((code) => lookup(lists, code, (c) => 'List ' + quoted(c) + NOT_IN_INPUT)),
      pages: deepFreeze(given.pages),
      copies: given.copies,
      user: deepFreeze(given.user),
      form: deepFreeze(given.form),
      language: given.language,
    });
  };

  const format = (value) => {
    if (typeof value === 'string') return value;
    try {
      const text = stringify(value);
      return text === undefined ? toText(value) : text;
    } catch (e) {
      return toText(value);
    }
  };
  const running = [];
  // The engine keeps ten guest frames, two per shared snippet, so the innermost failing call reports the whole chain.
  let failing = false;
  const runningNow = () => (running.length === 0 ? '' : running[running.length - 1]);
  const runningCopy = () => {
    const copy = [];
    for (let i = 0; i < running.length; i++) copy[i] = running[i];
    return copy;
  };

  let logsFull = false;
  const logger = (level) =>
    freeze((...args) => {
      if (logsFull) return;
      let text = '';
      for (let i = 0; i < args.length; i++) text += (i === 0 ? '' : ' ') + format(args[i]);
      logsFull = host('log', level + '\n' + runningNow() + '\n' + text) === 'full';
    });

  class HttpError extends NativeError {
    constructor(connection, response) {
      super(response.statusText || 'HTTP ' + response.status);
      this.name = 'HttpError';
      this.connection = connection;
      this.status = response.status;
      this.statusText = response.statusText;
      this.response = response;
    }
  }

  class ConnectionError extends NativeError {
    constructor(connection, cause, message) {
      super(message);
      this.name = 'ConnectionError';
      this.connection = connection;
      this.cause = cause;
    }
  }

  class PolicyError extends NativeError {
    constructor(connection) {
      super('The call left connection "' + connection + '"');
      this.name = 'PolicyError';
      this.connection = connection;
    }
  }

  const listOf = (value) => {
    const values = isArray(value) ? value : [value];
    const list = [];
    for (let i = 0; i < values.length; i++) list[i] = toText(values[i]);
    return list;
  };
  const headerList = (headers) => {
    const list = [];
    const names = keysOf(headers || {});
    for (let i = 0; i < names.length; i++) {
      const values = listOf(headers[names[i]]);
      for (let j = 0; j < values.length; j++) list[list.length] = [names[i], values[j]];
    }
    return list;
  };
  const queryMap = (query) => {
    const map = {};
    const names = keysOf(query || {});
    for (let i = 0; i < names.length; i++) map[names[i]] = listOf(query[names[i]]);
    return map;
  };

  const response = (answer) =>
    freeze({
      status: answer.status,
      statusText: answer.statusText,
      headers: freeze(answer.headers),
      body: answer.body,
      json() {
        return answer.body === '' ? null : parse(answer.body);
      },
    });

  const connection = (code) => {
    const request = (method, path, options) => {
      const settings = options || {};
      let body = settings.body;
      let json = false;
      if (body === undefined || body === null) {
        body = null;
      } else if (typeof body === 'object') {
        body = stringify(body);
        json = true;
      } else if (typeof body !== 'string') {
        throw new NativeTypeError('Body must be an object, an array or a string');
      }
      const call = {
        connection: code,
        method: toText(method),
        path: path === undefined || path === null ? '' : toText(path),
        query: queryMap(settings.query),
        headers: headerList(settings.headers),
        body,
        json,
        snippets: runningCopy(),
      };
      const answer = parse(host('call', stringify(call)));
      if (answer.answered) {
        const result = response(answer.answered);
        if (result.status < 200 || result.status > 299) throw new HttpError(code, result);
        return result;
      }
      if (answer.unreachable) throw new ConnectionError(code, answer.unreachable.cause, answer.unreachable.message);
      if (answer.refused) throw new PolicyError(code);
      throw new NativeError(answer.rejected);
    };
    const withBody = (method) =>
      freeze((path, body, options) => {
        const settings = options || {};
        return request(method, path, { query: settings.query, headers: settings.headers, body });
      });
    const withoutBody = (method) => freeze((path, options) => request(method, path, options));
    return freeze({
      code,
      request: freeze(request),
      get: withoutBody('GET'),
      delete: withoutBody('DELETE'),
      head: withoutBody('HEAD'),
      post: withBody('POST'),
      put: withBody('PUT'),
      patch: withBody('PATCH'),
    });
  };

  const PASS_THROUGH = freeze({ then: true, toJSON: true, constructor: true, valueOf: true, toString: true });
  const strict = (kind, target) =>
    new NativeProxy(freeze(target), {
      get(object, key) {
        if (typeof key === 'symbol' || hasOwn(PASS_THROUGH, key)) return object[key];
        if (!hasOwn(object, key)) throw new NativeError('Unknown ' + kind + ' "' + toText(key) + '"');
        return object[key];
      },
    });

  const connections = {};
  for (let i = 0; i < setup.connections.length; i++) connections[setup.connections[i]] = connection(setup.connections[i]);
  // A computing run hands out a connection for any name, so the host refuses every call with one reason.
  const anyConnection = () => {
    const handedOut = createObject(null);
    return new NativeProxy(freeze({}), {
      get(object, key) {
        if (typeof key === 'symbol' || hasOwn(PASS_THROUGH, key)) return object[key];
        const code = toText(key);
        if (!hasOwn(handedOut, code)) handedOut[code] = connection(code);
        return handedOut[code];
      },
    });
  };

  const KINDS = freeze({ STRING: 'string', NUMBER: 'number', BOOLEAN: 'boolean', OBJECT: 'object', ARRAY: 'array' });
  const kindOf = (value) => {
    if (value === null) return 'null';
    if (isArray(value)) return 'array';
    return typeof value;
  };
  const DAYS_IN_MONTH = freeze([31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]);
  const digits = (text, from, to) => {
    let number = 0;
    for (let i = from; i < to; i++) {
      if (text[i] < '0' || text[i] > '9') return -1;
      number = number * 10 + (text[i] - '0');
    }
    return number;
  };
  const isDate = (value) => {
    if (typeof value !== 'string' || value.length !== 10 || value[4] !== '-' || value[7] !== '-') return false;
    const year = digits(value, 0, 4);
    const month = digits(value, 5, 7);
    const day = digits(value, 8, 10);
    if (year < 1 || month < 1 || month > 12 || day < 1) return false;
    const leap = month === 2 && year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
    return day <= DAYS_IN_MONTH[month - 1] + (leap ? 1 : 0);
  };
  const fits = (type, value) => {
    if (type === 'NUMBER') return typeof value === 'number' && isFiniteNumber(value);
    if (type === 'DATE') return isDate(value);
    return kindOf(value) === KINDS[type];
  };
  const refuse = (failure, message) => {
    host('param', stringify({ message, failure }));
    throw new NativeTypeError(message);
  };
  const named = (code) => 'Shared snippet ' + code;

  const compiled = {};
  let api;
  const shared = (code, params) => {
    const declared = {};
    for (let i = 0; i < params.length; i++) declared[params[i].name] = params[i];
    return function (arg) {
      const given = arg === undefined ? {} : arg;
      if (kindOf(given) !== 'object') {
        refuse({ code: 'NOT_AN_OBJECT', snippet: code, received: kindOf(given) }, named(code) + ' takes an object of parameters');
      }
      const keys = keysOf(given);
      for (let i = 0; i < keys.length; i++) {
        if (!hasOwn(declared, keys[i])) {
          refuse({ code: 'UNKNOWN', snippet: code, parameter: keys[i] }, named(code) + ' has no parameter ' + keys[i]);
        }
      }
      for (let i = 0; i < params.length; i++) {
        const name = params[i].name;
        const value = hasOwn(given, name) ? given[name] : undefined;
        if (value === undefined || value === null) {
          if (params[i].required) {
            refuse(
              { code: value === undefined ? 'MISSING' : 'NULL', snippet: code, parameter: name },
              named(code) + ' needs parameter ' + name,
            );
          }
        } else if (!fits(params[i].type, value)) {
          refuse(
            {
              code: 'WRONG_TYPE',
              snippet: code,
              parameter: name,
              expected: params[i].type,
              received: kindOf(value),
              preview: format(value),
            },
            named(code) + ': parameter ' + name + ' is not of type ' + params[i].type,
          );
        }
      }
      const loaded = compiled[code];
      if (loaded === undefined || typeof loaded.body !== 'function') {
        host('syntax', code);
        throw new NativeError(named(code) + ' could not be read');
      }
      const input = parse(stringify(given));
      failing = false;
      running[running.length] = code;
      let finished = false;
      try {
        // Not a method of anything: the code would find the holder in `this`.
        const body = loaded.body;
        let value = body(input, api, undefined);
        if (loaded.exports) {
          const main = value;
          // A class cannot be called; no other function has a `prototype` that takes no value.
          const prototype = typeof main === 'function' ? describe(main, 'prototype') : undefined;
          if (typeof main !== 'function' || (prototype !== undefined && prototype.writable === false)) {
            throw new NativeTypeError(named(code) + ': what it exports by default is not a function');
          }
          value = main();
        }
        const text = stringify(value);
        finished = true;
        return text === undefined ? undefined : parse(text);
      } finally {
        if (!finished && !failing) {
          failing = true;
          let chain = running[0];
          for (let i = 1; i < running.length; i++) chain = chain + ',' + running[i];
          host('chain', chain);
        }
        running.length = running.length - 1;
      }
    };
  };
  const snippets = {};
  for (let i = 0; i < setup.snippets.length; i++) {
    snippets[setup.snippets[i].code] = freeze(shared(setup.snippets[i].code, setup.snippets[i].params));
  }

  api = freeze({
    connections: setup.compute ? anyConnection() : strict('connection', connections),
    variables: strict('variable', setup.variables),
    snippets: strict('snippet', snippets),
    log: logger('INFO'),
  });

  if (hasOwn(setup, 'input')) {
    defineProperty(globalThis, 'input', { value: printInput(setup.input), writable: false, configurable: false });
  } else {
    globalThis.event = event;
  }
  defineProperty(globalThis, 'console', {
    writable: false,
    configurable: false,
    value: freeze({
      log: logger('INFO'),
      info: logger('INFO'),
      debug: logger('DEBUG'),
      warn: logger('WARN'),
      error: logger('ERROR'),
    }),
  });
  defineProperty(globalThis, 'wms', { value: api, writable: false, configurable: false });

  // A module's top level returns nothing to the host, so its wrapper hands the entry's promise or a shared body here.
  let handed;
  let armed;
  const hand = (body) => {
    handed = body;
  };
  const disarm = () => {
    if (armed !== undefined) delete globalThis[armed];
    armed = undefined;
  };

  return freeze({
    // Reading the hand removes it: the call takes it before evaluating its argument, the author's code.
    arm(name) {
      disarm();
      armed = toText(name);
      defineProperty(globalThis, armed, {
        configurable: true,
        get() {
          disarm();
          return hand;
        },
      });
    },
    disarm,
    handed() {
      const body = handed;
      handed = undefined;
      return body;
    },
    // With `exports` the body gives the function to call: the one the code exports.
    register(code, body, exports) {
      compiled[code] = { body, exports };
    },
    call(code, input) {
      if (!hasOwn(snippets, code)) throw new NativeError('Unknown snippet "' + toText(code) + '"');
      const text = stringify(snippets[code](parse(input)));
      return text === undefined ? null : text;
    },
    // A computing run's value as JSON text, or null when the code returned nothing; a value that cannot be written throws.
    result(value) {
      const text = stringify(value);
      return text === undefined ? null : text;
    },
  });
});
