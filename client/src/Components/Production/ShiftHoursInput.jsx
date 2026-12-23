import React from "react";
import { Input } from "reactstrap";
import { useAlert } from "../../context/AlertContext";
import { MINUTES_OVER_MESSAGE, parseShiftHours, typedShift } from "../../utils/shiftHours";

/**
 * Components/Production/ShiftHoursInput.jsx
 * ───────────────────────────────────────────
 * The Planned Operator Shift box on every data entry form: typed as
 * hours:minutes ("7:45" is 7 h 45 min, and stays "7:45"). A "." or "," types
 * the ":" (a phone keypad has none). The minutes stop at 59 — a 60th minute is
 * the next hour — and the whole shift at `max` (24 h): a keystroke past either
 * is refused with a popup saying why (`onExceedMax(max, hours)` for the
 * ceiling, when given). Like NumberInput, it is a text box whose value stays a
 * string; the page converts it on save (utils/shiftHours.js).
 */
const ShiftHoursInput = ({ name, value, onChange, max = 24, onExceedMax, maxLength = 5, decimals, ...rest }) => {
  const { warning } = useAlert();
  const handleChange = (e) => {
    const { text, reason } = typedShift(e.target.value);
    if (text === null) {
      if (reason === "minutes") warning(MINUTES_OVER_MESSAGE);
      return;
    }
    const hours = parseShiftHours(text).hours;
    const prev = parseShiftHours(value).hours;
    const falling = prev !== null && hours !== null && hours < prev;
    if (Number.isFinite(max) && hours !== null && hours > max + 1e-9 && !falling) {
      if (onExceedMax) onExceedMax(max, hours);
      else warning(`Planned Operator Shift can't be more than ${max} hours.`);
      return;
    }
    // The page reads the value off the event, so it gets the ":" in place of a ".".
    if (text !== e.target.value) e.target.value = text;
    onChange(e);
  };
  return (
    <Input
      type="text"
      bsSize="sm"
      inputMode="decimal"
      autoComplete="off"
      placeholder="h:mm"
      name={name}
      value={value ?? ""}
      onChange={handleChange}
      maxLength={maxLength}
      {...rest}
    />
  );
};

export default ShiftHoursInput;
