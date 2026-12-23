class Job extends Promise {}
Job.reject(new Error("aside"));
wms.log("on");
