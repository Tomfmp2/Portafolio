import { serve } from "../helper";
import { solve } from "./cloud";

serve(solve, (cloud) => [cloud.buffer]);
