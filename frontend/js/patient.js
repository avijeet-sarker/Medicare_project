import { ask } from "./ui.js";
import { calendar } from "./workspace.js";
import { directory, mountDirectory } from "./doctor-search.js";
import { api, esc, field, select, notify } from "./api.js";
import { start, edit, list, button, save, find, textArea, bio, modal, file } from "./dashboard.js";
async function details(id) {
  const { doctors, slots } = await api("doctors/search", { doctor: id });
  if (!doctors.length) throw Error("This doctor is no longer listed. Refresh your search.");
  return { doctor: doctors[0], slots };
}
async function book(id, a) {
  const { doctor, slots } = await details(id);
  const options = slots.map((s) => [s.id, s.starts]);
  if (!options.length) return notify("No other available times.");
  edit(
    a ? "Reschedule" : "Book appointment",
    "<strong>" +
      esc(doctor.name) +
      " · ₹" +
      doctor.fee +
      "</strong>" +
      select("Clinic date and time", "slot", options) +
      textArea("Reason", "reason", a?.reason),
    "book",
    a ? { id: a.id } : {},
    "Request appointment",
  );
  calendar(slots);
}
start(
  {
    "Find doctors": directory,
  },
  {
    directory,
    mountDirectory,
    book,
    move: (id) => {
      const a = find("appointments", id);
      return book(a.doctor, a);
    },
    view: async (id) => {
      const { doctor, slots } = await details(id);
      modal(
        "Doctor profile",
        bio(doctor) +
          "<p>" +
          esc(doctor.department) +
          "</p><h3>Available times</h3>" +
          list(slots, (s) => "<p>" + esc(s.starts) + "</p>", "No open slots.") +
          (slots.length ? button("Book Appointment", "book", id) : ""),
      );
    },
    upload: () =>
      edit(
        "Upload medical record",
        '<p class="notice">Your records are shared with doctors while you have a confirmed appointment with them.</p>' +
          field("Title", "title") +
          '<label>Notes<textarea name="note" maxlength="500"></textarea></label>' +
          file("image", true),
        "record",
      ),
    removeRecord: async (id) =>
      (await ask("Delete this record permanently?")) && save("record/remove", { id }),
  },
);
