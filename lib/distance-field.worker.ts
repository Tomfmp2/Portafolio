import { fieldOf } from "./distance-field";
import { serve } from "./helper";

serve(fieldOf, (field) => [field.buffer]);
