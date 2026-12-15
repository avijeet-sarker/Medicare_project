import { ask } from "./ui.js";
import { esc } from "./api.js";
import { field } from "./api.js";
import { start, data, edit, list, button, save, find, textArea } from "./dashboard.js";
start(
  {
    Patients: () => {
      const patients = new Map();
      for (const a of data.appointments) {
        if (!patients.has(a.patient)) patients.set(a.patient, { name: a.person, visits: [] });
        patients.get(a.patient).visits.push(a);
      }
      return (
        '<section class="panel">' +
        list(
          [...patients.values()],
          (p) =>
            '<details class="patient-group"><summary>' +
            esc(p.name) +
            " · " +
            p.visits.length +
            " visits</summary>" +
            p.visits
              .map(
                (a) =>
                  '<div class="row"><div class="grow"><h3>' +
                  esc(a.starts) +
                  " · " +
                  esc(a.status) +
                  "</h3><p>" +
                  esc(a.reason) +
                  "</p></div>" +
                  (a.instructions ? button("Prescription", "read", a.id) : "") +
                  (a.approvedNote ? button("Consultation note", "approvedNote", a.id) : "") +
                  "</div>",
              )
              .join("") +
            "</details>",
          "Patients appear here after an appointment request.",
        ) +
        "</section>"
      );
    },
    Availability: () =>
      button("Add time slot", "add") +
      '<p class="notice">Available times in clinic local time. Reserved slots appear under Appointments.</p><div class="schedule">' +
      list(
        data.slots,
        (s) =>
          '<div class="card">' + s.starts + button("Remove", "remove", s.id, "danger") + "</div>",
        "No open time slots.",
      ) +
      "</div>",
  },
  {
    add: () =>
      edit("New appointment slot", field("Date and time", "starts", "", "datetime-local"), "slot"),
    remove: async (id) => (await ask("Remove this time?")) && save("slot/remove", { id }),
    write: (id) =>
      edit(
        "Prescription #" + id,
        textArea("Instructions", "instructions", find("appointments", id).instructions, 5000),
        "prescription",
        { id },
      ),
  },
);
