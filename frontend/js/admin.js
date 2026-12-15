import { ask } from "./ui.js";
import { esc } from "./api.js";
import { field, select, patientFields, notify } from "./api.js";
import {
  start,
  page,
  data,
  edit,
  list,
  button,
  save,
  find,
  doctorForm,
  row,
  panel,
  bio,
} from "./dashboard.js";
const doctors = () => page === "Doctors";
function filter(f = {}) {
  return list(
    data[page.toLowerCase()].filter(
      (u) =>
        [u.name, u.email, u.phone, u.specialty]
          .join(" ")
          .toLowerCase()
          .includes((f.q || "").toLowerCase()) &&
        (!f.active || u.active == f.active),
    ),
    (u) =>
      '<div class="card">' +
      (doctors() ? bio(u) : "") +
      row(u.name + " · " + (u.active ? "Active" : "Inactive"), u.email + " · " + u.phone) +
      '<div class="actions">' +
      button("Edit", "edit", u.id) +
      (doctors() ? button("Generate Temporary Password", "resetDoctor", u.id) : "") +
      button(u.active ? "Deactivate" : "Activate", "toggle", u.id) +
      (doctors() ? button("Delete", "delete", u.id, "danger") : "") +
      "</div></div>",
    "No matching accounts.",
  );
}
function directory() {
  return (
    '<form class="filters" id="filters"><input name="q" placeholder="Search accounts"><select name="active"><option value="">All accounts</option><option value="1">Active</option><option value="0">Inactive</option></select>' +
    (doctors() ? button("Add doctor", "add") : "") +
    '</form><div class="directory" id="results">' +
    filter() +
    "</div>"
  );
}
function catalog(key) {
  return panel(
    button("Add " + key.slice(0, -1), key) +
      list(data[key], (r) =>
        row(
          r.name,
          r.department ? find("departments", r.department).name : "",
          button("Edit", key, r.id) + button("Delete", "remove" + key, r.id, "danger"),
        ),
      ),
  );
}
function manage(key, id) {
  const u = find(key, id),
    spec = key === "specializations";
  if (spec && !data.departments.length) return notify("Add a department first.");
  edit(
    key === "departments" ? "Department" : "Specialization",
    field("Name", "name", u?.name) +
      (spec
        ? select(
            "Department",
            "department",
            data.departments.map((d) => [d.id, d.name]),
            u?.department,
          )
        : ""),
    key,
    id ? { id } : {},
  );
}
const remove = async (key, id) =>
  (await ask("Delete this entry?")) && save(key + "/remove", { id });
start(
  {
    Doctors: directory,
    Patients: directory,
    Departments: () =>
      '<div class="twocol">' + catalog("departments") + catalog("specializations") + "</div>",
    "Activity log": () =>
      panel(
        '<div class="tablewrap"><table><thead><tr><th>Account</th><th>Activity</th><th>Time</th></tr></thead><tbody>' +
          data.logs
            .map(
              (l) =>
                "<tr><td>" +
                esc(l.name) +
                "</td><td>" +
                esc(l.action) +
                "</td><td>" +
                esc(l.created) +
                "</td></tr>",
            )
            .join("") +
          "</tbody></table></div>",
      ),
  },
  {
    filter,
    add: () => doctorForm(),
    resetDoctor: (id) => {
      const doctor = find("doctors", id);
      edit("Reset doctor password",
        "<p>Reset access for <strong>" + esc(doctor.name) + "</strong> (" + esc(doctor.email) +
        ")? This invalidates the current password and signs the doctor out on all devices.</p>" +
        field("Your administrator password", "current", "", "password", 'autocomplete="current-password"') +
        '<label><input type="checkbox" name="confirmed" value="yes" required> I confirm this password reset</label>',
        "doctor/reset", { id }, "Reset password");
    },
    edit: (id) =>
      doctors()
        ? doctorForm(find("doctors", id))
        : edit("Patient account", patientFields(find("patients", id)), "patient", { id }),
    toggle: async (id) =>
      (await ask("Change account access?")) &&
      save("account", { id, active: !find(page.toLowerCase(), id).active }),
    delete: async (id) =>
      (await ask("Remove doctor? History will be retained.")) &&
      save("account", { id, active: false, remove: true }),
    departments: (id) => manage("departments", id),
    specializations: (id) => manage("specializations", id),
    removedepartments: (id) => remove("departments", id),
    removespecializations: (id) => remove("specializations", id),
  },
);
