# Scripted stand-in for the Messages API. No credentials, no network. Each Bash call in SCRIPT is sent once, in order.
import json, sys, os
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
SCRIPT = json.load(open(sys.argv[2]))
LOG = sys.argv[3]
class H(BaseHTTPRequestHandler):
    def log_message(self,*a): pass
    def do_HEAD(self): self.send_response(200); self.end_headers()
    def do_GET(self):
        self.send_response(200); self.send_header('content-type','application/json'); self.end_headers(); self.wfile.write(b'{"data":[]}')
    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers.get('content-length',0))) or b'{}')
        path = self.path.split('?')[0]
        if not path.endswith('/v1/messages'):
            self.send_response(200); self.send_header('content-type','application/json'); self.end_headers()
            self.wfile.write(b'{"input_tokens":1}'); return
        tools = [t.get('name') for t in body.get('tools',[])]
        msgs = body.get('messages',[])
        results = []
        for m in msgs:
            if m['role']=='user' and isinstance(m['content'],list):
                for c in m['content']:
                    if c.get('type')=='tool_result':
                        txt = c.get('content'); txt = txt if isinstance(txt,str) else ' '.join(x.get('text','') for x in (txt or []) if isinstance(x,dict))
                        results.append({'id':c['tool_use_id'],'is_error':c.get('is_error',False),'text':txt[:600]})
        n = len(results)
        if 'Bash' in tools and n < len(SCRIPT):
            step = SCRIPT[n]
            name, inp = ("Bash", {"command": step, "description": "repro step"}) if isinstance(step, str) else (step["tool"], step["input"])
            content=[{"type":"tool_use","id":f"toolu_{n:02d}","name":name,"input":inp}]; stop="tool_use"
        else:
            content=[{"type":"text","text":"done"}]; stop="end_turn"
            if 'Bash' in tools:
                json.dump(results, open(LOG,'w'), indent=1)
        msg={"id":"msg_mock","type":"message","role":"assistant","model":body.get('model','m'),"content":content,"stop_reason":stop,"stop_sequence":None,"usage":{"input_tokens":1,"output_tokens":1}}
        if body.get('stream'):
            self.send_response(200); self.send_header('content-type','text/event-stream'); self.end_headers()
            def ev(t,d): self.wfile.write(f"event: {t}\ndata: {json.dumps(d)}\n\n".encode())
            m0=dict(msg); m0['content']=[]; m0['stop_reason']=None
            ev('message_start',{"type":"message_start","message":m0})
            for i,c in enumerate(content):
                if c['type']=='text':
                    ev('content_block_start',{"type":"content_block_start","index":i,"content_block":{"type":"text","text":""}})
                    ev('content_block_delta',{"type":"content_block_delta","index":i,"delta":{"type":"text_delta","text":c['text']}})
                else:
                    ev('content_block_start',{"type":"content_block_start","index":i,"content_block":{"type":"tool_use","id":c['id'],"name":c['name'],"input":{}}})
                    ev('content_block_delta',{"type":"content_block_delta","index":i,"delta":{"type":"input_json_delta","partial_json":json.dumps(c['input'])}})
                ev('content_block_stop',{"type":"content_block_stop","index":i})
            ev('message_delta',{"type":"message_delta","delta":{"stop_reason":stop,"stop_sequence":None},"usage":{"output_tokens":1}})
            ev('message_stop',{"type":"message_stop"})
        else:
            self.send_response(200); self.send_header('content-type','application/json'); self.end_headers(); self.wfile.write(json.dumps(msg).encode())
ThreadingHTTPServer(('127.0.0.1',int(sys.argv[1])),H).serve_forever()
