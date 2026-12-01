"""Local Windows profile editor; never sends profile data to a service."""
import json,os,tkinter as tk
from tkinter import ttk,messagebox
from server import PROFILES,NAMES
root=tk.Tk();root.title('RGHS — Local profile settings');root.geometry('850x700')
data=json.loads(PROFILES.read_text(encoding='utf-8'));selected=tk.StringVar(value=NAMES[0]);current=NAMES[0]
frm=ttk.Frame(root,padding=16);frm.pack(fill='both',expand=True)
ttk.Label(frm,text='Profile (use only genuine, authorized candidate information)').pack(anchor='w')
combo=ttk.Combobox(frm,textvariable=selected,values=NAMES,state='readonly');combo.pack(fill='x',pady=(5,12))
ttk.Label(frm,text='Verified candidate facts and resume generation prompt').pack(anchor='w');prompt=tk.Text(frm,height=15,wrap='word',undo=True);prompt.pack(fill='both',expand=True,pady=(5,10))
ttk.Label(frm,text='Styling guide').pack(anchor='w');style=tk.Text(frm,height=10,wrap='word',undo=True);style.pack(fill='both',expand=True,pady=(5,10))
def capture():data[current]={'prompt':prompt.get('1.0','end-1c'),'style':style.get('1.0','end-1c')}
def display():
    for widget,key in ((prompt,'prompt'),(style,'style')):widget.delete('1.0','end');widget.insert('1.0',data[current].get(key,''))
def switch(event=None):
    global current
    capture();current=selected.get();display()
def save():
    capture();tmp=PROFILES.with_suffix('.tmp');tmp.write_text(json.dumps(data,indent=2,ensure_ascii=False),encoding='utf-8');os.replace(tmp,PROFILES);messagebox.showinfo('Saved','Profile prompts saved locally.')
combo.bind('<<ComboboxSelected>>',switch);ttk.Button(frm,text='Save profiles',command=save).pack(anchor='e');display();root.mainloop()
