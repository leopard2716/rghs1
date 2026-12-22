import tkinter as tk
from tkinter import ttk, messagebox
from proxy_settings import load, save


def edit(parent=None):
    win = tk.Toplevel(parent) if parent else tk.Tk()
    win.title("RGHS — ChatGPT proxy")
    frame = ttk.Frame(win, padding=18)
    frame.pack()
    try:
        data = load()
    except Exception:
        messagebox.showwarning("Proxy", "Cannot read the saved proxy. Save new settings or clear it.", parent=win)
        data = None
    ttk.Label(frame, text="ChatGPT only • All profiles • HTTPS via CONNECT").grid(columnspan=2, pady=8)
    fields = {}
    for row, key in enumerate(("host", "port", "username", "password"), 1):
        ttk.Label(frame, text=key.title()).grid(row=row, column=0, sticky="w")
        field = ttk.Entry(frame, width=36, show="*" if key == "password" else "")
        field.insert(0, (data or {}).get(key, ""))
        field.grid(row=row, column=1, padx=10, pady=4)
        fields[key] = field
    ttk.Label(frame, text="Credentials are optional. Restart the backend after changes.").grid(columnspan=2, pady=8)

    def apply(clear=False):
        try:
            save(None if clear else {key: field.get() for key, field in fields.items()})
        except ValueError as error:
            return messagebox.showerror("Invalid proxy", str(error), parent=win)
        except Exception:
            return messagebox.showerror("Proxy", "Cannot save settings. Check Windows user and data folder permissions.", parent=win)
        win.destroy()

    ttk.Button(frame, text="Clear proxy", command=lambda: apply(True)).grid(row=6, column=0)
    ttk.Button(frame, text="Save proxy", command=apply).grid(row=6, column=1, sticky="e")
    if parent:
        win.grab_set()
    else:
        win.mainloop()


if __name__ == "__main__":
    edit()
